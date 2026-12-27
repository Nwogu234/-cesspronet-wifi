import { createRequire } from 'node:module';
const require = createRequire('/opt/node22/lib/node_modules/');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('playwright-core')); }
const B = 'http://localhost:3111';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
const p = await ctx.newPage();
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('PASS', m); };

// lodge link from router login page
await p.goto(`${B}/connect?router=PINK%20LODGE%20ROUTER`);
ok(p.url().endsWith('/my-plan') && (await p.textContent('.lodge-bar')).includes('OKC Lodge'), 'old router name leads to My WiFi at OKC Lodge');
// No Plans tab (CLEMENCE, 27 Dec): My WiFi is home and shows the lodge's plans to a guest with no plan
ok(!(await p.locator('.app-tabs a', { hasText: 'Plans' }).count()) && (await p.locator('.plan-row').count()) > 0, 'tabs are My WiFi, Earn, Profile; plans shown on My WiFi');
// the lodge page goes straight to plans: plan price only, no fee text (CLEMENCE, 27 Dec)
const lodgeText = await p.textContent('main');
ok(!/fee/i.test(lodgeText) && !lodgeText.includes('Choose a plan') && lodgeText.includes('₦1,000'), 'lodge page: plan price only, no fee line, no heading');
// Buy opens checkout, which lists the payment fee and the total before payment
await p.locator('.plan-row', { hasText: '2days 6gb' }).getByRole('button', { name: 'Buy' }).click();
await p.waitForURL(/\/pay\/confirm/);
const sum = await p.textContent('.checkout');
ok(sum.includes('Payment fee') && sum.includes('₦50') && sum.includes('₦1,050') && !/paystack|opay|service fee/i.test(sum), 'checkout shows Payment fee ₦50 and total ₦1,050');
// buy without account -> register
await p.getByRole('button', { name: 'Pay ₦1,050' }).click();
// a new buyer is sent straight to Create account (older builds went to Log in first)
await p.waitForURL(/\/(login|register)/);
if (p.url().includes('/login')) await p.getByRole('link', { name: 'Create an account' }).click();
await p.fill('#name', 'Ada Test'); await p.fill('#email', 'ada@test.local'); await p.fill('#phone', '0801 234 5678'); await p.fill('#password', 'secret12');
await p.check('input[name=consent]');
await p.getByRole('button', { name: 'Create account' }).click();
// after sign-up the chosen plan goes straight to payment (older builds returned to the lodge page first)
await p.waitForURL(/\/(l\/okc-lodge|pay\/fake)/);
ok(true, 'registered and carried on with the chosen plan');
if (!p.url().includes('/pay/fake')) {
  await p.locator('.plan-row', { hasText: '2days 6gb' }).getByRole('button', { name: 'Buy' }).click();
  await p.getByRole('button', { name: /^Pay ₦/ }).click();
  await p.waitForURL(/\/pay\/fake/);
}
const ref = new URL(p.url()).searchParams.get('reference');
// callback before paying must NOT show a code
const p2 = await ctx.newPage();
await p2.goto(`${B}/pay/callback?reference=${ref}`);
ok((await p2.textContent('main')).includes('not confirmed'), 'no code before payment');
await p2.close();
await p.getByRole('button', { name: 'Pay (pretend)' }).click();
await p.waitForURL(/\/pay\/callback/);
const code = (await p.textContent('.ticket-code')).trim();
ok(/^DEMO[123]$/.test(code), `code shown after payment: ${code}`);
await p.screenshot({ path: '/tmp/e2e/receipt.png', fullPage: true });
await p.reload();
ok((await p.textContent('.ticket-code')).trim() === code, 'reload shows the same code');
await p.goto(`${B}/my-plan`);
ok((await p.textContent('main')).includes(code), 'code listed under My plan');
// another customer cannot see this order
const ctx2 = await browser.newContext();
const q = await ctx2.newPage();
await q.goto(`${B}/register`);
await q.fill('#name', 'Bola Other'); await q.fill('#email', 'bola@test.local'); await q.fill('#phone', '08099999999'); await q.fill('#password', 'secret12'); await q.check('input[name=consent]');
await q.getByRole('button', { name: 'Create account' }).click();
await q.waitForURL((u) => !/login|register/.test(u.pathname));
const r = await q.goto(`${B}/pay/callback?reference=${ref}`);
ok(r.status() === 404 && !(await q.content()).includes(code), 'other customer cannot open the receipt');
// duplicate phone
await q.goto(`${B}/logout`); await q.goto(`${B}/register`);
await q.fill('#name', 'Dup'); await q.fill('#email', 'dup@test.local'); await q.fill('#phone', '+2348012345678'); await q.fill('#password', 'secret12'); await q.check('input[name=consent]');
await q.getByRole('button', { name: 'Create account' }).click();
await q.waitForURL(/register\?e=/);
ok((await q.textContent('main')).includes('already has an account'), 'duplicate phone refused');
// wrong password
await q.goto(`${B}/login`); await q.fill('#who', '08012345678'); await q.fill('#password', 'wrong');
await q.getByRole('button', { name: 'Log in' }).click(); await q.waitForURL(/login\?e=1/);
ok(true, 'wrong password refused');

// admin
const a = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
const g = await a.goto(`${B}/admin`);
ok(a.url().includes('/admin/login'), 'admin pages need a login');
await a.fill('#email', 'owner@test.local'); await a.fill('#password', 'local-test-pass');
await a.getByRole('button', { name: 'Log in' }).click(); await a.waitForURL(`${B}/admin`);
ok((await a.textContent('main')).includes('₦1,050'), 'stock page shows today\'s sale incl. ₦50 fee');
await a.goto(`${B}/admin/upload`);
await a.selectOption('select[name=lodge]', 'OKC Lodge'); await a.selectOption('select[name=plan]', '2days 6gb');
await a.fill('input[name=batch]', 'E2E'); await a.fill('textarea', 'NEW1\nNEW2\nDEMO1\nbad code');
await a.getByRole('button', { name: 'Upload' }).click(); await a.waitForURL(/report=/);
const rep = await a.textContent('.note');
ok(rep.includes('2 accepted, 2 rejected'), 'upload report: ' + rep.slice(0, 60));
await a.screenshot({ path: '/tmp/e2e/upload.png', fullPage: true });
await a.goto(`${B}/admin/sales`);
await a.getByRole('button', { name: 'Revoke code' }).first().click(); await a.waitForURL(/admin\/sales/);
await a.goto(`${B}/admin/disable`);
ok((await a.textContent('main')).includes(code), 'revoked code is on the disable list');
await a.getByRole('button', { name: 'Disabled on router' }).click();
await a.waitForSelector('.tag.ok');
ok(true, 'disable task ticked');
await a.goto(`${B}/admin/plans`);
await a.locator('details', { hasText: 'Add a plan at BGL Old' }).locator('summary').click();
const f = a.locator('details', { hasText: 'Add a plan at BGL Old' });
await f.locator('input[name=name]').fill('3hrs'); await f.locator('input[name=price]').fill('300'); await f.locator('input[name=duration_value]').fill('3'); await f.locator('select[name=duration_unit]').selectOption('hour');
await f.getByRole('button', { name: 'Add plan' }).click(); await a.waitForURL(/saved=1/);
ok((await a.textContent('main')).includes('3hrs'), 'plan added');
await a.goto(`${B}/admin`); await a.screenshot({ path: '/tmp/e2e/stock.png', fullPage: true });
await browser.close();
