// Last-resort reset with TOTP_RESET_EMAIL (run after e2e_totp.mjs, site started with TOTP_RESET_EMAIL=owner@test.local
// and VERCEL_DEPLOYMENT_ID set). Two-step login: forced setup for Lord admins, live code + recovery code to turn on, one use per code,
// recovery login, wrong-code limit, reset by another Lord admin ends their sessions.
// Needs a fresh demo DB with owner@test.local / ownerpass123, TOTP_KEY set, and the site on :3111.
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111';
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function unb32(s) { let bits = 0, v = 0; const out = []; for (const ch of s.replace(/\s/g, '')) { v = (v << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); }
function code(keyBuf, step) {
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', keyBuf).update(m).digest(); const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
const now = () => Math.floor(Date.now() / 30000);
// RFC 6238 test vector (SHA-1, T=59s): 94287082 -> last 6 digits.
ok(code(Buffer.from('12345678901234567890'), 1) === '287082', 'test helper matches RFC 6238 vector');

const browser = await chromium.launch();
const text = async (p) => (await p.textContent('body')) ?? '';
// Server actions redirect on the client, so wait for the URL to change rather than for the load state.
async function submit(p, name) {
  const before = p.url();
  await p.getByRole('button', { name }).click();
  await p.waitForURL((u) => u.toString() !== before, { timeout: 15000 }).catch(() => {});
  await p.waitForLoadState('networkidle');
}
async function login(who, pw) {
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.goto(`${B}/admin/login`); await p.fill('#email', who); await p.fill('#password', pw);
  await p.getByRole('button', { name: 'Log in' }).click(); await p.waitForLoadState('networkidle'); return { ctx, p };
}
async function setup(p) {
  await p.getByRole('button', { name: 'Start' }).click(); await p.waitForLoadState('networkidle');
  const key = unb32((await p.textContent('code')).trim());
  const codes = await p.$$eval('ul li', (l) => l.map((x) => x.textContent.trim()));
  return { key, codes };
}


const a = await login('owner@test.local', 'ownerpass123');
ok(a.p.url().endsWith('/admin/login/setup'), 'TOTP_RESET_EMAIL resets that admin at password login');
const k = await setup(a.p);
await a.p.fill('#code', code(k.key, now())); await a.p.fill('#recovery', k.codes[0]); await submit(a.p, 'Turn on two-step login');
ok(a.p.url().includes('/admin?saved='), 'sets up again');
const b2 = await login('owner@test.local', 'ownerpass123');
ok(b2.p.url().endsWith('/admin/login/two-step'), 'flag left set does not reset again in the same deployment');
await browser.close();
