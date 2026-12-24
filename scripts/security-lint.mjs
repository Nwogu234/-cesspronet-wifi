#!/usr/bin/env node
// Security lint for this repository. Run: node scripts/security-lint.mjs [--history] [--base <git ref>]
// Rules are explained in docs/security/README.md. A finding accepted on purpose carries
// "security-reviewed: <reason>" on the same line or the line above. There is no ignore file.
// Output never prints a matched secret, only where it is.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const SECRET_RULES = [
  ['paystack-secret-key', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/],
  ['paystack-webhook-secret', /\bwhsec_[A-Za-z0-9+/=_-]{10,}/],
  // A local development address (localhost / 127.0.0.1) is not a secret.
  ['database-url-with-password', /\bpostgres(?:ql)?:\/\/[^\s:@/'"`]+:[^\s@/'"`]+@(?!localhost[:/]|127\.0\.0\.1[:/])/],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['neon-password', /\bnpg_[A-Za-z0-9]{10,}/],
  ['resend-api-key', /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{8,}/],
  ['github-token', /\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/],
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/],
  ['slack-token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
];

const REVIEWED = /security-reviewed:\s*\S/;
const reviewed = (lines, i) => REVIEWED.test(lines[i] ?? '') || REVIEWED.test(lines[i - 1] ?? '');
const SKIP_FILES = new Set(['package-lock.json']);
const TEXT_EXT = /\.(?:[cm]?[jt]sx?|json|sql|md|ya?ml|toml|txt|css|html|py|sh|env|example|gitignore)$/i;

function git(args, cwd) { return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }); }

/** Secret rules over one file's text. */
export function scanSecrets(file, text) {
  const out = [];
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    for (const [rule, re] of SECRET_RULES) if (re.test(line) && !reviewed(lines, i)) out.push({ file, line: i + 1, rule });
  });
  return out;
}

/** Secret rules over every line ever added in git history (all branches). */
export function scanHistory(cwd) {
  const out = [];
  let commit = '', file = '';
  for (const line of git(['log', '-p', '--all', '--no-color', '--no-ext-diff', '--format=commit %H'], cwd).split('\n')) {
    if (line.startsWith('commit ')) { commit = line.slice(7, 19); continue; }
    if (line.startsWith('+++ ')) { file = line.slice(6); continue; }
    if (!line.startsWith('+') || SKIP_FILES.has(path.basename(file))) continue;
    for (const [rule, re] of SECRET_RULES) if (re.test(line) && !REVIEWED.test(line)) out.push({ file: `${file} @${commit}`, line: 0, rule });
  }
  return out;
}

/** Migration files: unique number prefix, and SECURITY DEFINER functions must fix search_path. */
export function checkMigrations(files) {
  const out = [], seen = new Map();
  for (const { file, text } of files) {
    const m = path.basename(file).match(/^(\d{4})_[a-z0-9_]+\.sql$/);
    if (!m) { out.push({ file, line: 0, rule: 'migration-name' }); continue; }
    if (seen.has(m[1])) out.push({ file, line: 0, rule: 'migration-number-reused', note: seen.get(m[1]) });
    seen.set(m[1], path.basename(file));
    const lines = text.split('\n');
    // Each "create ... function" statement up to its closing "$$;" or "$$ ..." end.
    const sql = text.toLowerCase();
    let at = 0;
    while ((at = sql.indexOf('security definer', at)) !== -1) {
      const start = sql.lastIndexOf('create', at);
      const end = sql.indexOf('$$', sql.indexOf('$$', at) + 2);
      const stmt = sql.slice(start, end === -1 ? undefined : end);
      const lineNo = sql.slice(0, at).split('\n').length;
      if (!/set\s+search_path\s*(=|to)/.test(stmt) && !reviewed(lines, lineNo - 1)) out.push({ file, line: lineNo, rule: 'security-definer-without-search-path' });
      at += 16;
    }
  }
  return out;
}

/** A migration already on the base branch has been applied somewhere: it may never change. */
export function checkAppliedMigrations(cwd, base) {
  const out = [];
  const diff = git(['diff', '--name-status', '--diff-filter=MDR', `${base}...HEAD`, '--', 'db/migrations'], cwd).trim();
  for (const row of diff ? diff.split('\n') : []) {
    const [status, file] = row.split('\t');
    out.push({ file, line: 0, rule: 'applied-migration-changed', note: status });
  }
  return out;
}

const ROUTE_AUTH = /^\s*\/\/\s*auth:\s*\S/m;
/** Every route handler says, on a "// auth:" line, what checks its caller. A secret check must fail closed. */
export function checkRoute(file, text) {
  const out = [];
  if (!ROUTE_AUTH.test(text)) out.push({ file, line: 0, rule: 'route-without-auth-line' });
  if (/CRON_SECRET/.test(text) && !/!\s*secret\s*\|\|/.test(text) && !REVIEWED.test(text)) out.push({ file, line: 0, rule: 'secret-check-not-fail-closed' });
  return out;
}

/** Every exported server action in an admin actions file checks the admin first. */
export function checkAdminActions(file, text) {
  const out = [];
  const lines = text.split('\n');
  const starts = [];
  lines.forEach((l, i) => { if (/^export\s+async\s+function\s+\w+/.test(l)) starts.push(i); });
  starts.forEach((s, k) => {
    const body = lines.slice(s, starts[k + 1] ?? lines.length).join('\n');
    if (!/\brequire(?:Admin|Owner)\s*\(/.test(body) && !reviewed(lines, s)) {
      out.push({ file, line: s + 1, rule: 'admin-action-without-check', note: lines[s].match(/function\s+(\w+)/)[1] });
    }
  });
  return out;
}

/** Every admin page checks the admin in the page itself, not only in a layout. */
export function checkAdminPage(file, text) {
  if (/^src\/app\/admin\/login\//.test(file)) return [];
  return /\brequire(?:Admin|Owner)\s*\(/.test(text) || REVIEWED.test(text) ? [] : [{ file, line: 0, rule: 'admin-page-without-check' }];
}

/** Rules over app code. */
export function checkAppCode(file, text) {
  const out = [];
  const lines = text.split('\n');
  lines.forEach((l, i) => {
    if (/NEXT_PUBLIC_\w*(?:SECRET|PRIVATE|PASSWORD|DATABASE|TOKEN)/.test(l) && !reviewed(lines, i)) out.push({ file, line: i + 1, rule: 'secret-in-public-env' });
    if (/dangerouslySetInnerHTML/.test(l) && !reviewed(lines, i)) out.push({ file, line: i + 1, rule: 'raw-html' });
  });
  return out;
}

/** The live-key guard must stay: a live Paystack key is refused unless PAYSTACK_ALLOW_LIVE=1. */
export function checkLiveGuard(text) {
  return /PAYSTACK_ALLOW_LIVE\s*!==\s*'1'/.test(text) && /\(sk\|rk\)_live_/.test(text)
    ? [] : [{ file: 'src/lib/paystack.ts', line: 0, rule: 'live-key-guard-missing' }];
}

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.next'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}

export function lintTree(root, { base } = {}) {
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');
  const tracked = new Set(git(['ls-files'], root).split('\n').filter(Boolean));
  const files = walk(root).map(rel).filter((f) => tracked.has(f));
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const out = [];
  for (const f of files) {
    if (SKIP_FILES.has(path.basename(f)) || !TEXT_EXT.test(f)) continue;
    const text = read(f);
    out.push(...scanSecrets(f, text));
    if (f.startsWith('src/')) out.push(...checkAppCode(f, text));
    if (f.startsWith('src/app/') && /\/route\.[jt]s$/.test(f)) out.push(...checkRoute(f, text));
    if (/^src\/app\/admin\/[^/]*actions\.ts$/.test(f)) out.push(...checkAdminActions(f, text));
    if (/^src\/app\/admin\/.*page\.tsx?$/.test(f)) out.push(...checkAdminPage(f, text));
  }
  out.push(...checkMigrations(files.filter((f) => f.startsWith('db/migrations/')).map((f) => ({ file: f, text: read(f) }))));
  out.push(...checkLiveGuard(fs.existsSync(path.join(root, 'src/lib/paystack.ts')) ? read('src/lib/paystack.ts') : ''));
  if (base) out.push(...checkAppliedMigrations(root, base));
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const root = process.cwd();
  const bi = args.indexOf('--base');
  const findings = args.includes('--history') ? scanHistory(root) : lintTree(root, { base: bi >= 0 ? args[bi + 1] : undefined });
  for (const f of findings) console.log(`${f.file}${f.line ? `:${f.line}` : ''}  ${f.rule}${f.note ? ` (${f.note})` : ''}`);
  console.log(findings.length ? `security-lint: ${findings.length} finding(s). See docs/security/README.md` : 'security-lint: clean');
  process.exit(findings.length ? 1 : 0);
}
