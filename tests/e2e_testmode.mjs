// Staff test mode, end to end. Needs a fresh database (SEED_DEMO=1, bootstrap admin owner@test.local / local-test-pass),
// PAYMENT_MODE=paystack with a live-looking key and no test key, and the site on http://localhost:3111.
//   DATABASE_URL=... node tests/e2e_testmode.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111';
const sql = (s) => execFileSync('psql', [process.env.DATABASE_URL, '-Atc', s]).toString().trim();
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const browser = await chromium.launch();
const card = (page, plan) => page.locator('.plan-row', { hasText: plan });

// --- a guest never sees test stock
const guest = await (await browser.newContext()).newPage();
await guest.goto(`${B}/l/okc-lodge`);
ok(await card(guest, '2days 6gb').getByRole('button', { name: 'Sold out' }).count() === 1, 'guest: plan with only test codes shows Sold out');
ok(await guest.locator('.test-strip').count() === 0, 'guest: no test banner');

// --- staff switch test mode on
const ctx = await browser.newContext();
const s = await ctx.newPage();
await s.goto(`${B}/admin`);
await s.fill('#email', 'owner@test.local'); await s.fill('#password', 'local-test-pass');
await s.getByRole('button', { name: /log in/i }).click();
await s.waitForURL((u) => u.pathname === '/admin');
ok((await s.textContent('.admin-mode')).includes('Real sales'), 'admin starts in production mode (Real sales)');
await s.getByRole('button', { name: 'Switch to test', exact: true }).click();
await s.waitForLoadState('networkidle');
ok((await s.textContent('.mode-bar')).includes('TEST MODE is on'), 'admin: test mode banner after switching');
await s.goto(`${B}/admin/stock`);
ok(/2days 6gb/.test(await s.textContent('main')) && /3/.test(await s.locator('tr', { hasText: '2days 6gb' }).first().textContent()), 'admin test mode: stock shows the 3 test codes');

// --- staff buy in test mode with the same browser
await s.goto(`${B}/register?next=/l/okc-lodge`);
await s.fill('#name', 'Staff Tester'); await s.fill('#email', 'staff@test.local'); await s.fill('#phone', '0801 234 5670'); await s.fill('#password', 'secret12');
await s.check('input[name=consent]'); await s.getByRole('button', { name: 'Create account' }).click();
await s.waitForURL((u) => u.pathname === '/l/okc-lodge');
ok(await s.locator('.test-strip').count() === 1, 'shop shows the test strip to staff in test mode');
await card(s, '2days 6gb').getByRole('button', { name: 'Buy' }).click();
await s.getByRole('button', { name: /^Pay ₦/ }).click();
await s.waitForURL(/\/pay\/fake/);
const ref = new URL(s.url()).searchParams.get('reference');
ok(sql(`select is_test from orders where reference='${ref}'`) === 't', 'order is labelled test');
ok((await guest.goto(`${B}/pay/fake?reference=${ref}`)).status() === 404, 'a non-staff browser cannot open the pretend page for a test order');
await s.getByRole('button', { name: 'Pay (pretend)' }).click();
await s.waitForURL(/\/pay\/callback/); await s.waitForLoadState('networkidle');
const code = (await s.textContent('.ticket-code')).trim();
ok(/^DEMO[123]$/.test(code), `test purchase gives a test code: ${code}`);
await s.goto(`${B}/my-plan`);
ok((await s.textContent('main')).includes(code), 'My plan shows the test order in test mode');
await s.goto(`${B}/admin/sales`);
ok((await s.textContent('main')).includes(ref), 'admin test mode: sales lists the test order');

// --- back to production: test data disappears from view, nothing is deleted
await s.getByRole('button', { name: 'Back to real sales', exact: true }).click();
await s.waitForLoadState('networkidle');
await s.goto(`${B}/admin/sales?all=1`);
ok(!(await s.textContent('main')).includes(ref), 'production mode: sales does not list the test order');
await s.goto(`${B}/my-plan`);
ok(!(await s.textContent('main')).includes(code), 'production mode: My plan hides the test order');
ok(sql(`select count(*) from orders where reference='${ref}' and status='fulfilled'`) === '1', 'test order is still kept in the database');
await s.goto(`${B}/l/okc-lodge`);
ok(await card(s, '2days 6gb').getByRole('button', { name: 'Sold out' }).count() === 1, 'production mode: staff see real stock (sold out)');

// --- a real order can never be paid on the pretend page, and never gets a test code
sql(`insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo) select 'REALREF1', customer_id, lodge_id, plan_id, amount_kobo from orders where reference='${ref}'`);
const r = await s.goto(`${B}/pay/fake?reference=REALREF1`);
ok(r.status() === 404, 'pretend payment page refuses a real order');
ok(sql(`select coalesce(hold_code((select id from orders where reference='REALREF1'), 20)::text, 'none')`) === 'none', 'real order is not given a test code');

// --- uploads in test mode are labelled test; in production they are real
await s.goto(`${B}/admin`); await s.getByRole('button', { name: 'Switch to test', exact: true }).click(); await s.waitForLoadState('networkidle');
await s.goto(`${B}/admin/upload`);
await s.selectOption('select[name=lodge]', { label: 'OKC Lodge' }).catch(() => {});
await s.selectOption('select[name=plan]', { label: 'weekly' }).catch(() => {}); // both are required since the wrong-lodge fix
await s.fill('textarea[name=pasted]', 'code,lodge,plan,batch\nTESTUP1,OKC Lodge,weekly,TB1');
await s.locator('main form button').last().click(); await s.waitForLoadState('networkidle');
ok(sql(`select is_test from codes where code='TESTUP1'`) === 't', 'code uploaded in test mode is labelled test');
await browser.close();
