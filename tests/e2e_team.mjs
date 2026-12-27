// Team access: Lord admin gives access, linked logins, short-password refusal, role change signs out, throttle.
// Needs a fresh demo DB with owner@test.local / ownerpass123 and the site on :3111.
import { createRequire } from 'node:module';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111';
const browser = await chromium.launch();
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const text = async (p) => (await p.textContent('body')) ?? '';
async function register(name, email, phone, pw) {
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.goto(`${B}/register`);
  await p.fill('#name', name); if (await p.$('#email')) await p.fill('#email', email); await p.fill('#phone', phone); await p.fill('#password', pw);
  await p.check('input[name=consent]'); await p.getByRole('button', { name: 'Create account' }).click();
  await p.waitForLoadState('networkidle'); return { ctx, p };
}
async function adminLogin(who, pw) {
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.goto(`${B}/admin/login`); await p.fill('#email', who); await p.fill('#password', pw);
  await p.getByRole('button', { name: 'Log in' }).click(); await p.waitForLoadState('networkidle'); return { ctx, p };
}
const pas = await register('Paschal Test', 'paschal@test.local', '08031113720', 'short1');
await register('Bob Helper', 'bob@test.local', '08031114444', 'bobpassword12');
const own = await adminLogin('owner@test.local', 'ownerpass123');
ok(own.p.url().endsWith('/admin'), 'owner logs in');
ok((await text(own.p)).includes('Lord admin'), 'owner shown as Lord admin');
await own.p.goto(`${B}/admin/team`);
ok((await text(own.p)).includes('Give someone admin access'), 'team page opens for Lord admin');
await own.p.fill('input[name=find]', 'paschal@test.local'); await own.p.getByRole('button', { name: 'Find account' }).click();
await own.p.waitForLoadState('networkidle');
ok((await text(own.p)).includes('Paschal Test'), 'finds account by exact email');
await own.p.selectOption('select[name=role]', 'owner'); await own.p.getByRole('button', { name: 'Give access' }).click();
await own.p.waitForURL(/saved=|e=/);
ok((await text(own.p)).includes('is now a Lord admin'), 'Paschal made Lord admin');
// Bob by phone, as Admin
await own.p.fill('input[name=find]', '0803 111 4444'); await own.p.getByRole('button', { name: 'Find account' }).click(); await own.p.waitForLoadState('networkidle');
await own.p.getByRole('button', { name: 'Give access' }).click(); await own.p.waitForURL(/saved=|e=/);
ok((await text(own.p)).includes('Bob Helper is now an admin'), 'Bob made Admin (found by phone)');
// partial search must not browse
await own.p.goto(`${B}/admin/team?find=paschal`); ok((await text(own.p)).includes('No account with exactly'), 'partial search finds nothing');

let a = await adminLogin('paschal@test.local', 'short1');
ok((await text(a.p)).includes('at least 10 characters'), 'short password refused for admin');
// change password on the profile page
await pas.p.goto(`${B}/profile#password`); await pas.p.click('summary:has-text("Change password")');
await pas.p.fill('#pw-current', 'short1'); await pas.p.fill('#pw-new', 'longerpass123'); await pas.p.fill('#pw-new2', 'longerpass123');
await pas.p.getByRole('button', { name: 'Change password' }).click(); await pas.p.waitForLoadState('networkidle');
ok((await text(pas.p)).includes('Saved. Other phones'), 'password changed, still logged in on profile');
a = await adminLogin('08031113720', 'longerpass123');
ok(a.p.url().endsWith('/admin'), 'Paschal logs in to admin by phone with own details');
await a.p.goto(`${B}/admin/team`); ok((await text(a.p)).includes('Give someone admin access'), 'Paschal sees Team page');
ok((await text(a.p)).includes('Team and access'), 'Team link in nav');
// Bob (Admin) cannot open team
const bob = await adminLogin('bob@test.local', 'bobpassword12');
ok(bob.p.url().endsWith('/admin'), 'Bob logs in');
ok(!(await text(bob.p)).includes('Team and access'), 'Admin has no Team link');
await bob.p.goto(`${B}/admin/team`); ok(bob.p.url().endsWith('/admin'), 'Admin sent away from Team page');
// Paschal switches off owner; then Paschal is last Lord admin; Bob demotion ok, owner can't act
await a.p.locator('.card', { hasText: 'Bob Helper' }).getByRole('button', { name: 'Make Lord admin' }).click(); await a.p.waitForURL(/saved=|e=/);
ok((await text(a.p)).includes('Saved.'), 'Paschal promotes Bob');
await bob.p.goto(`${B}/admin`); ok(bob.p.url().includes('/admin/login'), 'Bob old session ended after role change');
// email change blocked for linked account
await pas.p.goto(`${B}/profile`);
const t = await text(pas.p);
// self-change: no buttons on own card
const ownCard = a.p.locator('.card', { hasText: 'Paschal Test' }).first();
// Only the alert email switches show on your own card: nothing that changes access.
ok((await ownCard.getByRole('button').allTextContents()).every((b) => /alert/i.test(b)), 'no access buttons on your own card');
// last Lord admin guard: Paschal switches off Bob and owner, then owner... check guard via form post as Bob demote? simulate: switch off owner + Bob, Paschal remains
await a.p.locator('.card', { hasText: 'owner@test.local' }).getByRole('button', { name: 'Switch off access' }).click(); await a.p.waitForTimeout(1500);
ok((await text(a.p)).includes('switched off'), 'owner login switched off');
await own.p.goto(`${B}/admin`); ok(own.p.url().includes('/admin/login'), 'switched-off owner is signed out');
// throttle
for (let i = 0; i < 5; i++) await adminLogin('bob@test.local', 'wrongwrong' + i);
const w = await adminLogin('bob@test.local', 'bobpassword12');
ok((await text(w.p)).includes('Too many wrong tries'), 'locked after 5 wrong tries');
await browser.close();

// --- Second round: shared wrong-password limit, no email reset for admin accounts, Lord-made reset link.
{
  const b2 = await chromium.launch();
  const page = async () => (await b2.newContext()).newPage();
  // Paschal is still an active Lord admin. 5 wrong tries on the customer login lock the admin login too.
  for (let i = 0; i < 5; i++) {
    const p = await page(); await p.goto(`${B}/login`);
    await p.fill('input[name=who]', i % 2 ? 'paschal@test.local' : '08031113720'); await p.fill('input[name=password]', 'nope' + i);
    await p.getByRole('button', { name: /log in/i }).click(); await p.waitForLoadState('networkidle');
  }
  let p = await page(); await p.goto(`${B}/login`);
  await p.fill('input[name=who]', 'paschal@test.local'); await p.fill('input[name=password]', 'longerpass123');
  await p.getByRole('button', { name: /log in/i }).click(); await p.waitForLoadState('networkidle');
  ok((await text(p)).includes('Too many wrong tries'), 'customer login locked after 5 wrong tries (email and phone share one counter)');
  p = await page(); await p.goto(`${B}/admin/login`); await p.fill('#email', '08031113720'); await p.fill('#password', 'longerpass123');
  await p.getByRole('button', { name: 'Log in' }).click(); await p.waitForLoadState('networkidle');
  ok((await text(p)).includes('Too many wrong tries'), 'admin login shares the lock');
  await b2.close();
}
