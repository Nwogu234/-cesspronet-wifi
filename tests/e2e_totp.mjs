// Two-step login: forced setup for Lord admins, live code + recovery code to turn on, one use per code,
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

// 1. Lord admin is sent to setup, and has no admin session yet.
const o = await login('owner@test.local', 'ownerpass123');
ok(o.p.url().endsWith('/admin/login/setup'), 'Lord admin without two-step is sent to setup');
await o.p.goto(`${B}/admin`); ok(o.p.url().includes('/admin/login'), 'no admin access before setup');
await o.p.goto(`${B}/admin/login/setup`);
const { key, codes } = await setup(o.p);
ok(codes.length === 10 && key.length === 20, 'setup shows a 160-bit key and 10 recovery codes');
// wrong live code refused
await o.p.fill('#code', '000000'); await o.p.fill('#recovery', codes[0]);
await submit(o.p, 'Turn on two-step login');
ok((await text(o.p)).includes('One of the two codes was not right'), 'wrong live code refused at setup');
// wrong recovery code refused
await o.p.fill('#code', code(key, now())); await o.p.fill('#recovery', 'aaaaa-bbbbb');
await submit(o.p, 'Turn on two-step login');
ok((await text(o.p)).includes('One of the two codes was not right'), 'wrong recovery code refused at setup');
await o.p.fill('#code', code(key, now())); await o.p.fill('#recovery', codes[0]);
await submit(o.p, 'Turn on two-step login');
ok(o.p.url().includes('/admin?saved='), 'setup with live code + recovery code turns it on and signs in');
await o.p.goto(`${B}/admin/login/setup`); ok((await text(o.p)).includes('already on'), 'setup page says already on');

// 2. Next login asks for the code; a used step is refused; the next step works.
const o2 = await login('owner@test.local', 'ownerpass123');
ok(o2.p.url().endsWith('/admin/login/two-step'), 'login with two-step on asks for the code');
await o2.p.goto(`${B}/admin`); ok(o2.p.url().includes('/admin/login'), 'step cookie alone gives no admin access');
await o2.p.goto(`${B}/admin/login/two-step`);
await o2.p.fill('#code', code(key, now() - 1)); await submit(o2.p, 'Continue');
ok(o2.p.url().includes('e=1'), 'a code from an already-used step is refused (one use)');
await o2.p.fill('#code', code(key, now() + 1)); await submit(o2.p, 'Continue');
ok(o2.p.url().endsWith('/admin'), 'a fresh code signs in');
// 3. Recovery code works once.
const o3 = await login('owner@test.local', 'ownerpass123');
await o3.p.fill('#code', codes[1].toUpperCase().replace('-', ' ')); await submit(o3.p, 'Continue');
ok(o3.p.url().endsWith('/admin'), 'recovery code signs in (case and spaces ignored)');
const o4 = await login('owner@test.local', 'ownerpass123');
await o4.p.fill('#code', codes[1]); await submit(o4.p, 'Continue');
ok(o4.p.url().includes('e=1'), 'a used recovery code is refused');
await o4.p.fill('#code', codes[0]); await submit(o4.p, 'Continue');
ok(o4.p.url().includes('e=1'), 'the recovery code used at setup is burnt');
for (let i = 0; i < 4; i++) { await o4.p.fill('#code', '123456'); await submit(o4.p, 'Continue'); }
ok(o4.p.url().includes('e=wait'), 'five wrong codes in a row means wait');

// 4. A second Lord admin; reset by the first ends their sessions.
{ const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.goto(`${B}/register`); await p.fill('#name', 'Paschal Test'); if (await p.$('#email')) await p.fill('#email', 'paschal@test.local');
  await p.fill('#phone', '08031113720'); await p.fill('#password', 'paschalpass123'); await p.check('input[name=consent]');
  await p.getByRole('button', { name: 'Create account' }).click(); await p.waitForLoadState('networkidle'); }
await o2.p.goto(`${B}/admin/team?find=paschal%40test.local`); await o2.p.selectOption('select[name=role]', 'owner');
await o2.p.getByRole('button', { name: 'Give access' }).click(); await o2.p.waitForURL(/saved=|e=/);
ok((await text(o2.p)).includes('is now a Lord admin'), 'Paschal made Lord admin');
const ps = await login('paschal@test.local', 'paschalpass123');
ok(ps.p.url().endsWith('/admin/login/setup'), 'new Lord admin (linked login) is sent to setup too');
const pk = await setup(ps.p);
await ps.p.fill('#code', code(pk.key, now())); await ps.p.fill('#recovery', pk.codes[3]);
await submit(ps.p, 'Turn on two-step login');
ok(ps.p.url().includes('/admin?saved='), 'Paschal turns on two-step');
await o2.p.goto(`${B}/admin/team`);
ok((await text(o2.p)).includes('two-step on'), 'Team page shows two-step on');
await o2.p.getByRole('button', { name: 'Reset two-step login' }).click(); await o2.p.waitForURL(/saved=|e=/);
ok((await text(o2.p)).includes('was reset'), 'Lord admin resets Paschal');
await ps.p.goto(`${B}/admin`); ok(ps.p.url().includes('/admin/login'), "reset ends Paschal's session");
const ps2 = await login('paschal@test.local', 'paschalpass123');
ok(ps2.p.url().endsWith('/admin/login/setup'), 'after reset Paschal sets it up again');
await browser.close();
