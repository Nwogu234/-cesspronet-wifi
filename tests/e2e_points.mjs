// CessPoints and Cesspro Ambassadors, end to end in a browser.
// Needs: the site on :3111 with PAYMENT_MODE=fake, a database prepared as in docs/cesspoints-ambassadors.md
// (Lospino D and BGL Old, a "Day plan" for 1,000 points with real codes DAYD1, DAYD2, DAYB1, a weekly plan with
// WEEKD1, WEEKD2), each lodge with a router row that has agent_token_hash set (lodges sell only when on the panel), Lord admin lord@test.local / local-test-pass-1, admin helper@test.local / local-test-pass-2.
// DATABASE_URL points at that database: the test moves one commission's 14-day wait into the past.
import { createRequire } from 'node:module';
import pg from 'pg';
const require = createRequire('/opt/node22/lib/node_modules/');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('playwright-core')); }
const B = 'http://localhost:3111';
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const browser = await chromium.launch();
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('PASS', m); };
const text = async (p) => (await p.textContent('main')) ?? '';
const shot = (p, n) => p.screenshot({ path: `/tmp/e2e/${n}.png`, fullPage: true });

async function register(ctx, name, email, phone) {
  const p = await ctx.newPage();
  await p.goto(`${B}/register?next=/my-plan`);
  await p.fill('#name', name); await p.fill('#email', email); if (phone) await p.fill('#phone', phone); await p.fill('#password', 'secret12');
  await p.check('input[name=consent]');
  await p.getByRole('button', { name: 'Create account' }).click();
  await p.waitForURL((u) => u.pathname === '/my-plan');
  return p;
}
async function adminLogin(email, pw) {
  const p = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  await p.goto(`${B}/admin/login`); await p.fill('#email', email); await p.fill('#password', pw);
  await p.getByRole('button', { name: 'Log in' }).click(); await p.waitForURL(`${B}/admin`);
  return p;
}
async function buy(p, plan) {
  await p.goto(`${B}/l/lospino-d`);
  await p.locator('.plan-row', { hasText: plan }).getByRole('button', { name: 'Buy' }).click();
  await p.getByRole('button', { name: /^Pay ₦/ }).click();
  await p.waitForURL(/\/pay\/fake/);
  await p.getByRole('button', { name: 'Pay (pretend)' }).click();
  await p.waitForURL(/\/pay\/callback/);
}

// ---------------------------------------------------------------- CessPoints
const cctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const c = await register(cctx, 'Ada Student', 'ada@test.local', '08011112222');
const big = async (p) => (await p.textContent('.earn-big'))?.trim();
await c.goto(`${B}/earn`);
ok((await big(c)) === '0', 'new customer starts with 0 points: ' + (await text(c)).slice(0, 200));
await buy(c, 'Weekly unlimited');
ok((await text(c)).includes('+500'), 'receipt shows +500 CessPoints for a N5,000 plan (fee earns nothing)');
await c.reload();
ok(((await text(c)).match(/\+500/g) ?? []).length === 1, 'reloading the receipt does not add points again');
await c.goto(`${B}/earn`);
ok((await big(c)) === '500' && (await text(c)).includes('500 more points to a free plan'), 'Earn: 500 points, 500 to go');
// Everything is about the chosen lodge (CLEMENCE, 27 Dec): the buyer opened Lospino D, so only its free plans show.
ok((await c.textContent('.lodge-bar')).includes('Lospino D') && !(await c.locator('.list-row', { hasText: 'BGL Old' }).count()), 'Earn: Lospino D chosen, BGL Old free plan hidden');
await shot(c, 'points-500');

// Lord admin adds points; a plain admin cannot see the form
const helper = await adminLogin('helper@test.local', 'local-test-pass-2');
const adaId = (await db.query(`select id from customers where email = 'ada@test.local'`)).rows[0].id;
await helper.goto(`${B}/admin/users/${adaId}?tab=points`);
ok((await text(helper)).includes('500 CessPoints') && !(await text(helper)).includes('Add or take away points'), 'admin sees points, no adjust form');
const lord = await adminLogin('lord@test.local', 'local-test-pass-1');
await lord.goto(`${B}/admin/users/${adaId}?tab=points`);
await lord.fill('input[name=points]', '1200'); await lord.fill('input[name=note]', 'Welcome gift');
await lord.getByRole('button', { name: 'Save points' }).click(); await lord.waitForURL(/pts=/);
ok((await text(lord)).includes('1,700 CessPoints'), 'Lord admin added 1,200 points');

// redeem: two taps at once must not spend twice (1,700 points = one free day only)
await c.goto(`${B}/earn`);
const dayVal = await c.locator('#pts-plan option', { hasText: 'Day plan' }).getAttribute('value');
await c.selectOption('#pts-plan', dayVal);
const c2 = await cctx.newPage(); await c2.goto(`${B}/earn`); await c2.selectOption('#pts-plan', dayVal);
await Promise.all([c.getByRole('button', { name: 'Use my points' }).click(), c2.getByRole('button', { name: 'Use my points' }).click()]);
await Promise.all([c.waitForLoadState('networkidle'), c2.waitForLoadState('networkidle')]);
const urls = [c.url(), c2.url()];
ok(urls.filter((u) => u.includes('/pay/callback')).length === 1 && urls.some((u) => u.includes('pts=')), `one redemption went through, the other was refused: ${urls.map((u) => u.replace(B, '')).join(' | ')}`);
const got = urls[0].includes('/pay/callback') ? c : c2;
const freeCode = (await got.textContent('.ticket-code')).trim();
ok(/^DAYD[12]$/.test(freeCode) && (await text(got)).includes('1,000 CessPoints'), `free day code shown, paid with points: ${freeCode}`);
await shot(got, 'points-redeemed');
await c.goto(`${B}/earn`);
ok((await big(c)) === '700', 'balance 700 on Earn');
await c.goto(`${B}/my-plan`);
const mp = await text(c);
ok(mp.includes(freeCode) && mp.includes('for 1,000 CessPoints'), 'free code listed under My WiFi');
await c.goto(`${B}/earn`);
const spent = await db.query(`select count(*)::int n, sum(points)::int s from point_spends`);
ok(spent.rows[0].n === 1 && spent.rows[0].s === 1000, 'exactly one spend of 1,000 points recorded');
const sold = await db.query(`select count(*)::int n from codes where state = 'sold' and code like 'DAYD%'`);
ok(sold.rows[0].n === 1, 'exactly one day code left stock');

// spending took the 500 order points first (they run out first), then 500 of the gift: the gift lot has 700 left
const lots = await db.query(`select source, remaining from point_lots order by created_at`);
ok(lots.rows.map((r) => `${r.source}:${r.remaining}`).join(',') === 'order:0,adjust:700', 'points spent from the lot that runs out first');
// expired points stop counting
await db.query(`update point_lots set expires_at = now() - interval '1 minute' where source = 'adjust'`);
await c.reload();
ok((await big(c)) === '0' && (await text(c)).includes('Expired after 90 days'), 'an expired lot stops counting and shows in history');
await db.query(`update point_lots set expires_at = now() + interval '90 days' where source = 'adjust'`);

// ---------------------------------------------------------------- Ambassadors
const s = await register(await browser.newContext({ viewport: { width: 390, height: 844 } }), 'Chiamaka Obi', 'chi@test.local', '08033334444');
await s.goto(`${B}/earn?tab=cash`);
await shot(s, 'earn-public');
await s.getByRole('checkbox').check();
await s.getByRole('button', { name: 'Get my code' }).click(); await s.waitForURL(/joined=1/);
const code = (await s.textContent('.code')).trim();
ok(/^CHIAMAKA\d{2,4}$/.test(code), `ambassador code made: ${code}`);
await shot(s, 'earn-dashboard');
await s.fill('#b-bank', 'OPay'); await s.fill('#b-num', '8033334444'); await s.fill('#b-name', 'Chiamaka Obi');
await s.getByRole('button', { name: 'Save bank details' }).click(); await s.waitForURL(/bank=1/);
ok(true, 'bank details saved');

// a hotel owner opens the link and asks for a quote
const h = await (await browser.newContext()).newPage();
// the link opens Cesspro's WhatsApp with the code in the message, and counts the opening
const wa = await fetch(`${B}/r/${code.toLowerCase()}`, { redirect: 'manual' });
const waTo = wa.headers.get('location') ?? '';
ok(wa.status === 303 && waTo.startsWith('https://wa.me/2347052313456?text=') && decodeURIComponent(waTo).includes(`Ambassador code: ${code}`), 'link opens WhatsApp with the code in the message: ' + decodeURIComponent(waTo).slice(0, 110));
const bad = await fetch(`${B}/r/NOSUCHCODE`, { redirect: 'manual' });
ok(!decodeURIComponent(bad.headers.get('location') ?? '').includes('Ambassador code'), 'an unknown code opens WhatsApp without a code');
const clicks = await db.query('select sum(clicks)::int n from ambassador_click_days');
ok(clicks.rows[0].n === 1, 'one opening counted, the unknown code not counted');
// the form version, for people without WhatsApp
await h.goto(`${B}/r/${code.toLowerCase()}?to=form`);
ok(h.url().endsWith('/#quote') && (await h.inputValue('input[name=ref]')) === code, 'form link fills the code in on the quote form');
await h.fill('input[name=name]', 'Mr Okafor'); await h.fill('input[name=phone]', '08055556666');
await h.fill('input[name=organisation]', 'Grand Lodge Hotel');
await h.check('input[value="Network installation"]');
await h.getByRole('button', { name: 'Request a quote' }).click(); await h.waitForURL(/sent=1/);
// the ambassador's own number with their own code is not linked
const own = await (await browser.newContext()).newPage();
await own.goto(`${B}/`); await own.fill('input[name=name]', 'Chi'); await own.fill('input[name=phone]', '08033334444');
await own.check('input[value="CCTV installation"]'); await own.fill('input[name=ref]', code);
await own.getByRole('button', { name: 'Request a quote' }).click(); await own.waitForURL(/sent=1/);
const leads = await db.query(`select phone, ambassador_id is not null linked from service_leads order by created_at`);
ok(leads.rows.length === 2 && leads.rows[0].linked && !leads.rows[1].linked, 'hotel lead linked to the ambassador, own lead not linked');

await s.goto(`${B}/earn?tab=cash`);
ok((await text(s)).includes('Grand Lodge Hotel') && !(await text(s)).includes('08055556666') && !(await text(s)).includes('2348055556666'), 'ambassador sees the introduction, not the phone number');

// staff: a customer who wrote on WhatsApp, typed in by hand with the code from their message
await helper.goto(`${B}/admin/leads`);
await helper.fill('form:has(button:text("Add lead")) input[name=name]', 'Mama Ngozi');
await helper.fill('form:has(button:text("Add lead")) input[name=phone]', '08012121212');
await helper.fill('form:has(button:text("Add lead")) input[name=ref]', code.toLowerCase());
await helper.getByRole('button', { name: 'Add lead' }).click(); await helper.waitForURL(/saved=1/);
await helper.goto(`${B}/admin/leads`);
await helper.fill('form:has(button:text("Add lead")) input[name=name]', 'Wrong Code');
await helper.fill('form:has(button:text("Add lead")) input[name=phone]', '08013131313');
await helper.fill('form:has(button:text("Add lead")) input[name=ref]', 'ZZZZ99');
await helper.getByRole('button', { name: 'Add lead' }).click(); await helper.waitForURL(/e=/);
ok((await text(helper)).includes('No active ambassador'), 'a wrong code is refused with a message, not dropped');
await helper.fill('form:has(button:text("Add lead")) input[name=name]', 'Later Code');
await helper.fill('form:has(button:text("Add lead")) input[name=phone]', '08014141414');
await helper.getByRole('button', { name: 'Add lead' }).click(); await helper.waitForURL(/saved=1/);
await helper.locator('details', { hasText: 'Later Code' }).locator('input[name=ref]').fill(code);
await helper.locator('details', { hasText: 'Later Code' }).getByRole('button', { name: 'Add code' }).click();
await helper.locator('details', { hasText: 'Later Code' }).getByText(`From ambassador ${code}`).waitFor();
const manual = await db.query(`select name, ambassador_id is not null linked from service_leads where source = 'manual' order by name`);
const got2 = manual.rows.map((r) => `${r.name}:${r.linked}`).join(',');
ok(got2 === 'Later Code:true,Mama Ngozi:true', 'code typed when adding, and added later, both link the ambassador: ' + got2);
await db.query(`delete from service_leads where source = 'manual'`);

// staff: lead -> job -> done and paid -> commission
await lord.goto(`${B}/admin/leads`);
ok((await text(lord)).includes(`From ambassador ${code}`), 'Leads page shows which ambassador sent it');
await lord.locator('details', { hasText: 'Grand Lodge Hotel' }).getByRole('button', { name: 'Turn into a job' }).click();
await lord.waitForURL(/admin\/jobs/);
const job = lord.locator('details[open]');
await job.locator('input[name=quote]').fill('1500000'); await job.locator('input[name=labour]').fill('400000'); await job.locator('input[name=paid]').fill('1000000');
await job.locator('select[name=status]').selectOption('done');
await job.getByRole('button', { name: 'Save job' }).click(); await lord.waitForURL(/saved=1/);
let com = await db.query('select * from commissions');
ok(com.rows.length === 0, 'no commission while the job is not paid in full');
await lord.goto(`${B}/admin/jobs?status=done`);
const job2 = lord.locator('details', { hasText: 'Grand Lodge Hotel' }); await job2.locator('summary').click();
await job2.locator('input[name=paid]').fill('1500000');
await job2.getByRole('button', { name: 'Save job' }).click(); await lord.waitForURL(/saved=1/);
com = await db.query('select * from commissions');
ok(com.rows.length === 1 && Number(com.rows[0].amount_kobo) === 40000_00 && com.rows[0].status === 'waiting', 'paid in full: N40,000 commission (10% of N400,000 labour), waiting');

await lord.goto(`${B}/admin/ambassadors`);
ok(!(await lord.getByRole('button', { name: 'Approve' }).count()), 'cannot approve before the 14 days');
await db.query(`update commissions set payable_from = now() - interval '1 minute'`);
await helper.goto(`${B}/admin/ambassadors`);
ok((await text(helper)).includes('₦40,000') && !(await helper.getByRole('button', { name: 'Approve' }).count()), 'plain admin sees it but cannot approve');
ok(!(await text(helper)).includes('8033334444') && (await text(helper)).includes('••••••4444'), 'plain admin sees only the last 4 digits of the account');
await lord.goto(`${B}/admin/ambassadors`);
ok((await text(lord)).includes('8033334444') && (await text(lord)).includes('Bank details changed today'), 'Lord admin sees the full account and the recent-change warning');
await shot(lord, 'admin-commissions');
await lord.getByRole('button', { name: 'Approve' }).click(); await lord.waitForURL(/saved=1/);
await lord.fill('input[name=transfer_ref]', 'TRF-E2E-1');
await lord.getByRole('button', { name: 'Mark as paid' }).click();
await lord.getByText('transfer TRF-E2E-1').waitFor({ state: 'attached' });
com = await db.query('select status, transfer_ref from commissions');
ok(com.rows[0].status === 'paid' && com.rows[0].transfer_ref === 'TRF-E2E-1', 'approved, then marked paid with the transfer reference');
await s.goto(`${B}/earn?tab=cash`);
ok((await text(s)).includes('Paid to you') && (await text(s)).includes('₦40,000'), 'ambassador sees N40,000 paid');
await lord.goto(`${B}/admin/ambassadors?tab=people`);
await shot(lord, 'admin-ambassadors-people');

// solar: 3% of the whole job, on a second lead by the same ambassador
const h2 = await (await browser.newContext()).newPage();
await h2.goto(`${B}/`); await h2.fill('input[name=name]', 'Mrs Eze'); await h2.fill('input[name=phone]', '08077778888');
await h2.check('input[value="Solar installation"]'); await h2.fill('input[name=ref]', code);
await h2.getByRole('button', { name: 'Request a quote' }).click(); await h2.waitForURL(/sent=1/);
await lord.goto(`${B}/admin/leads`);
await lord.locator('details', { hasText: 'Mrs Eze' }).getByRole('button', { name: 'Turn into a job' }).click(); await lord.waitForURL(/admin\/jobs/);
const sj = lord.locator('details[open]');
await sj.locator('input[name=quote]').fill('2500000'); await sj.locator('input[name=paid]').fill('2500000'); await sj.locator('select[name=status]').selectOption('done');
await sj.getByRole('button', { name: 'Save job' }).click(); await lord.waitForURL(/saved=1/);
com = await db.query(`select amount_kobo, rule from commissions where status = 'waiting'`);
ok(com.rows.length === 1 && com.rows[0].rule === 'solar' && Number(com.rows[0].amount_kobo) === 75000_00, 'solar job: N75,000 (3% of N2,500,000)');

// pausing stops new links
await lord.goto(`${B}/admin/ambassadors?tab=people`);
await lord.getByRole('button', { name: 'Pause' }).click(); await lord.waitForURL(/saved=1/);
const h3 = await (await browser.newContext()).newPage();
await h3.goto(`${B}/`); await h3.fill('input[name=name]', 'Late'); await h3.fill('input[name=phone]', '08099990000');
await h3.check('input[value="CCTV installation"]'); await h3.fill('input[name=ref]', code);
await h3.getByRole('button', { name: 'Request a quote' }).click(); await h3.waitForURL(/sent=1/);
const late = await db.query(`select ambassador_id from service_leads where phone = '2348099990000'`);
ok(late.rows[0].ambassador_id === null, 'a paused ambassador gets no new leads');

for (const p of [s, lord]) { await p.setViewportSize({ width: 390, height: 844 }); }
await lord.goto(`${B}/admin/ambassadors`); await shot(lord, 'admin-commissions-phone');
await s.goto(`${B}/earn?tab=cash`); await shot(s, 'earn-phone');
await browser.close(); await db.end();
