// Unit tests for the security lint. Run: node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAdminActions, checkAdminPage, checkLiveGuard, checkMigrations, checkRoute, checkAppCode, scanSecrets } from './security-lint.mjs';

const rules = (findings) => findings.map((f) => f.rule);
// Fake secrets are built at run time so this file itself never holds one.
const fake = (prefix) => prefix + 'A1b2C3d4E5f6G7h8J9k0';

test('secrets are found, and a reviewed line is accepted', () => {
  assert.deepEqual(rules(scanSecrets('x.ts', `const k = '${fake('sk_live_')}';`)), ['paystack-secret-key']);
  assert.deepEqual(rules(scanSecrets('x.ts', `k=${fake('whsec_')}`)), ['paystack-webhook-secret']);
  assert.deepEqual(rules(scanSecrets('x', 'DATABASE_URL=postgresql://app:' + 'hunter2xyz@ep-x.neon.tech/db')), ['database-url-with-password']);
  assert.deepEqual(rules(scanSecrets('x', '-----BEGIN ' + 'PRIVATE KEY-----')), ['private-key']);
  assert.deepEqual(rules(scanSecrets('x', `// security-reviewed: fixture\nconst k = '${fake('sk_test_')}';`)), []);
  assert.deepEqual(rules(scanSecrets('x', 'DATABASE_URL=postgres://postgres:postgres@localhost:5432/wifi')), []);
  assert.deepEqual(rules(scanSecrets('x', 'PAYSTACK_SECRET_KEY=')), []);
  assert.deepEqual(rules(scanSecrets('x', "/^(sk|rk)_live_/.test(k)")), []);
});

test('migrations: names, reused numbers, security definer', () => {
  const ok = { file: 'db/migrations/0001_init.sql', text: 'create table a (id int primary key);' };
  assert.deepEqual(rules(checkMigrations([ok])), []);
  assert.deepEqual(rules(checkMigrations([ok, { file: 'db/migrations/0001_other.sql', text: '' }])), ['migration-number-reused']);
  assert.deepEqual(rules(checkMigrations([{ file: 'db/migrations/fix.sql', text: '' }])), ['migration-name']);
  const bad = 'create function f() returns int language sql security definer as $$ select 1 $$;';
  const good = "create function f() returns int language sql security definer set search_path = '' as $$ select 1 $$;";
  assert.deepEqual(rules(checkMigrations([{ file: 'db/migrations/0002_f.sql', text: bad }])), ['security-definer-without-search-path']);
  assert.deepEqual(rules(checkMigrations([{ file: 'db/migrations/0002_f.sql', text: good }])), []);
});

test('routes must state their auth, and a secret check must fail closed', () => {
  assert.deepEqual(rules(checkRoute('r.ts', 'export async function GET() {}')), ['route-without-auth-line']);
  assert.deepEqual(rules(checkRoute('r.ts', '// auth: none (public by design): x\nexport async function GET() {}')), []);
  const open = "// auth: CRON_SECRET\nconst secret = process.env.CRON_SECRET;\nif (secret && h !== `Bearer ${secret}`) return no;";
  assert.deepEqual(rules(checkRoute('r.ts', open)), ['secret-check-not-fail-closed']);
  const closed = "// auth: CRON_SECRET\nconst secret = process.env.CRON_SECRET;\nif (!secret || h !== `Bearer ${secret}`) return no;";
  assert.deepEqual(rules(checkRoute('r.ts', closed)), []);
});

test('admin actions must check the admin', () => {
  const src = [
    "'use server';",
    'export async function good(f) { await requireAdmin(); }',
    'export async function owner(f) {',
    '  await requireOwner();',
    '}',
    'export async function bad(f) { await q("delete from codes"); }',
    '// security-reviewed: the login itself',
    'export async function adminLogin(f) {}',
  ].join('\n');
  assert.deepEqual(checkAdminActions('a.ts', src).map((f) => f.note), ['bad']);
});

test('admin pages check the admin themselves', () => {
  assert.deepEqual(rules(checkAdminPage('src/app/admin/(panel)/x/page.tsx', 'export default async function X() { return 1; }')), ['admin-page-without-check']);
  assert.deepEqual(rules(checkAdminPage('src/app/admin/(panel)/x/page.tsx', 'export default async function X() { await requireAdmin(); }')), []);
  assert.deepEqual(rules(checkAdminPage('src/app/admin/login/page.tsx', 'export default function L() {}')), []);
});

test('app code: public env names and raw HTML', () => {
  assert.deepEqual(rules(checkAppCode('a.tsx', 'process.env.NEXT_PUBLIC_PAYSTACK_SECRET')), ['secret-in-public-env']);
  assert.deepEqual(rules(checkAppCode('a.tsx', '<div dangerouslySetInnerHTML={{ __html: x }} />')), ['raw-html']);
  assert.deepEqual(rules(checkAppCode('a.tsx', 'process.env.NEXT_PUBLIC_SITE_URL')), []);
});

test('the live-key guard must stay', () => {
  assert.deepEqual(rules(checkLiveGuard("if (/^(sk|rk)_live_/.test(k) && process.env.PAYSTACK_ALLOW_LIVE !== '1') throw e;")), []);
  assert.deepEqual(rules(checkLiveGuard('return process.env.PAYSTACK_SECRET_KEY;')), ['live-key-guard-missing']);
});
