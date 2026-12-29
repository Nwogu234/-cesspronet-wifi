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
ok((await big(c)) === '500' && (await text(c)).includes('500 more points to a free day'), 'Earn: 500 points, 500 to go');
ok((await c.textContent('.lodge-bar')).includes('Lospino D'), 'Earn: Lospino D chosen');
await c.goto(`${B}/l/lospino-d`); await c.locator('.plan-row', { hasText: 'Weekly unlimited' }).getByRole('button', { name: 'Buy' }).click(); await c.waitForURL(/\/pay\/confirm/);
ok(!(await c.locator('input[name=free_days]').count()), 'checkout shows nothing about free days with 500 points');
await shot(c, 'points-500');

// Lord admin adds points; a plain admin cannot see the form
const helper = await adminLogin('helper@test.local', 'local-test-pass-2');
const adaId = (await db.query(`select id from customers where email = 'ada@test.local'`)).rows[0].id;
await helper.goto(`${B}/admin/users/${adaId}?tab=points`);
ok((await text(helper)).includes('500 CessPoints') && !(await text(helper)).includes('Add or take away points'), 'admin sees points, no adjust form');
const lord = await adminLogin('lord@test.local', 'local-test-pass-1');
await lord.goto(`${B}/admin/users/${adaId}?tab=points`);
await lord.fill('input[name=points]', '500'); await lord.fill('input[name=note]', 'Welcome gift');
await lord.getByRole('button', { name: 'Save points' }).click(); await lord.waitForURL(/pts=/);
ok((await text(lord)).includes('1,000 CessPoints'), 'Lord admin added 500 points');

// free days only while buying a plan. Enough stock for what follows: extra Day and Weekly codes.
await db.query(`insert into codes (lodge_id, plan_id, code, batch) select lodge_id, plan_id, code || s, batch from codes, unnest(array['X','Y']) s where code in ('DAYD1','DAYD2','WEEKD1')`);
await c.goto(`${B}/earn`);
ok((await text(c)).includes('Add free days when you buy your next plan') && !(await c.getByRole('button', { name: /Get my free days|Use my points/ }).count()), 'Earn: free days come with the next plan, no stand-alone swap');
async function toCheckout(p, plan) {
  await p.goto(`${B}/l/lospino-d`);
  await p.locator('.plan-row', { hasText: plan }).getByRole('button', { name: 'Buy' }).click();
  await p.waitForURL(/\/pay\/confirm/);
}
async function checkout(p, plan, days) {
  await toCheckout(p, plan);
  if (days) await p.check(`input[name=free_days][value="${days}"]`);
  await p.getByRole('button', { name: /^Pay ₦/ }).click();
  await p.waitForURL(/\/pay\/fake/);
}
const heldCodes = async () => (await db.query(`select count(*)::int n from codes where state = 'held'`)).rows[0].n;
const spends = async () => (await db.query(`select count(*)::int n, coalesce(sum(points), 0)::int s from point_spends`)).rows[0];
// 1. 1,700 points: 1 day offered, not 2. Ticked, then cancelled: nothing spent, codes back
await toCheckout(c, 'Weekly unlimited');
ok((await text(c)).includes('Add free days') && (await c.locator('input[name=free_days][value="1"]').count()) === 1 && !(await c.locator('input[name=free_days][value="2"]').count()), 'checkout offers 1 free day with 1,000 points, not 2');
await shot(c, 'checkout-free-days');
// main lodge: points only work at Ada's main lodge (Lospino D, where she bought first), unless a Lord admin sets another
const atBgl = async () => { await c.goto(`${B}/l/bgl-old`); await c.locator('.plan-row', { hasText: 'Day plan' }).getByRole('button', { name: 'Buy' }).click(); await c.waitForURL(/\/pay\/confirm/); return c.locator('input[name=free_days]').count(); };
ok((await atBgl()) === 0, 'no free days at a lodge that is not her main lodge');
await c.goto(`${B}/earn`);
ok((await text(c)).includes('Points work at Lospino D only'), 'Earn names the main lodge');
await lord.goto(`${B}/admin/users/${adaId}?tab=points`);
ok((await text(lord)).includes('points only work here): Lospino D'), 'admin sees her main lodge');
await lord.selectOption('select[name=lodge_id]', { label: 'BGL Old' }); await lord.getByRole('button', { name: 'Save main lodge' }).click(); await lord.waitForURL(/pts=Main/);
ok((await atBgl()) > 0, 'after the admin moves her main lodge, BGL Old offers free days');
await toCheckout(c, 'Weekly unlimited');
ok(!(await c.locator('input[name=free_days]').count()), 'and Lospino D no longer does');
await lord.goto(`${B}/admin/users/${adaId}?tab=points`);
await lord.selectOption('select[name=lodge_id]', { label: 'Lospino D' }); await lord.getByRole('button', { name: 'Save main lodge' }).click(); await lord.waitForURL(/pts=Main/);
ok((await db.query(`select l.slug from customers c join lodges l on l.id = c.main_lodge_id where c.id = $1`, [adaId])).rows[0]?.slug === 'lospino-d', 'admin set it back to Lospino D');
await helper.goto(`${B}/admin/users/${adaId}?tab=points`);
ok(!(await helper.getByRole('button', { name: 'Save main lodge' }).count()), 'a plain admin cannot change the main lodge');
await checkout(c, 'Weekly unlimited', 1);
ok((await heldCodes()) === 2, 'plan code and free-day code held while paying');
await c.getByRole('button', { name: 'Cancel' }).click(); await c.waitForURL(/\/wifi/);
ok((await heldCodes()) === 0 && (await spends()).n === 0, 'cancelled payment: codes released, no points spent');
// 2. two checkouts with 1 free day each, paid at the same moment: the points cover one voucher only
const c2 = await cctx.newPage();
await checkout(c, 'Weekly unlimited', 1);
await checkout(c2, 'Day plan', 1);
await Promise.all([c.getByRole('button', { name: 'Pay (pretend)' }).click(), c2.getByRole('button', { name: 'Pay (pretend)' }).click()]);
await Promise.all([c.waitForURL(/\/pay\/callback/), c2.waitForURL(/\/pay\/callback/)]);
const counts = [await c.locator('.ticket-code').count(), await c2.locator('.ticket-code').count()].sort().join(',');
ok(counts === '1,2', 'both plans delivered, only one came with the free day: ' + counts);
const got = (await c.locator('.ticket-code').count()) === 2 ? c : c2;
const freeCode = (await got.locator('.ticket-code').nth(1).textContent()).trim();
ok(/^DAYD/.test(freeCode) && (await text(got)).includes('Your free day (1,000 CessPoints)') && (await text(got)).includes('Start your free day by'), `voucher shown on the receipt with a start-by date: ${freeCode}`);
await shot(got, 'receipt-free-day');
let sp = await spends();
ok(sp.n === 1 && sp.s === 1000, 'exactly one spend of 1,000 points recorded');
const dropped = await db.query(`select count(*)::int n from orders where free_with is not null and status = 'abandoned' and note like '%not enough points%'`);
ok(dropped.rows[0].n === 1 && (await heldCodes()) === 0, 'the second voucher was dropped, nothing taken, its code back in stock');
const paidRef = (await db.query(`select p.reference from orders p join orders f on f.free_with = p.id where f.status = 'fulfilled'`)).rows[0].reference;
await got.goto(`${B}/pay/callback?reference=${paidRef}`);
ok((await spends()).n === 1, 'opening the receipt again spends nothing more');
await c.goto(`${B}/earn`);
ok((await text(c)).includes('My free-day vouchers') && (await text(c)).includes('1 free day · Lospino D') && (await text(c)).includes('start by'), 'voucher listed on CessPoints with its start-by date');
await c.goto(`${B}/my-plan`);
ok((await text(c)).includes(freeCode), 'free code also listed under My WiFi');

const lots = await db.query(`select source, remaining from point_lots order by created_at`);
ok(lots.rows.slice(0, 2).map((r) => `${r.source}:${r.remaining}`).join(',') === 'order:0,adjust:0', 'the voucher took the 500 order points and the 500 gift');

// 3. a 2-day voucher with a plan: two Day codes, one voucher
await lord.goto(`${B}/admin/users/${adaId}?tab=points`);
await lord.fill('input[name=points]', '1500'); await lord.fill('input[name=note]', 'Top up for test');
await lord.getByRole('button', { name: 'Save points' }).click(); await lord.waitForURL(/pts=/);
const before = (await db.query(`select coalesce(sum(remaining), 0)::int n from point_lots where remaining > 0 and expires_at > now()`)).rows[0].n;
await toCheckout(c, 'Weekly unlimited');
ok((await c.locator('input[name=free_days][value="2"]').count()) === 1, `with ${before} points 2 days are offered`);
await checkout(c, 'Weekly unlimited', 2);
await c.getByRole('button', { name: 'Pay (pretend)' }).click(); await c.waitForURL(/\/pay\/callback/);
ok((await c.locator('.ticket-code').count()) === 3 && (await text(c)).includes('Free day 2 of 2'), 'plan code plus two free-day codes on the receipt');
await shot(c, 'receipt-2-free-days');
await c.goto(`${B}/earn`);
ok((await text(c)).includes('2 free days · Lospino D'), '2-day voucher listed');
await shot(c, 'vouchers-list');
// 4. a voucher not started by its date is switched off on the router
await db.query(`update orders set use_by = now() - interval '1 minute' where free_with = (select free_with from orders where voucher_day = 2 order by created_at desc limit 1)`);
const runCron = async () => (await (await fetch(`${B}/api/cron/notify`, { headers: { authorization: 'Bearer e2e-cron-secret' } })).json()).vouchersExpired;
const dRouter = (await db.query(`select r.id from routers r join lodges l on l.id = r.lodge_id where l.slug = 'lospino-d'`)).rows[0].id;
const day1 = (await db.query(`select c.code from orders o join codes c on c.id = o.code_id where o.voucher_day = 1 and o.free_with is not null order by o.created_at desc limit 1`)).rows[0].code;
// a router that has not reported for over an hour: nothing is switched off
await db.query(`update routers set last_seen_at = now() - interval '2 hours' where id = $1`, [dRouter]);
ok((await runCron()) === 0, 'stale router: no code switched off');
// a code online right now on the router: left alone
await db.query(`update routers set last_seen_at = now() where id = $1`, [dRouter]);
await db.query(`insert into router_sessions (router_id, user_name) values ($1, $2)`, [dRouter, day1]);
ok((await runCron()) === 0, 'a voucher with a code online now is left alone (both days)');
await db.query(`delete from router_sessions where router_id = $1 and user_name = $2`, [dRouter, day1]);
const cron = { vouchersExpired: await runCron() };
ok(cron.vouchersExpired === 2, 'cron switched off the 2 unused codes: ' + cron.vouchersExpired);
const cmds = await db.query(`select payload->>'name' name from router_commands where kind = 'disable_user' and requested_by is null`);
const revoked = await db.query(`select count(*)::int n from codes where state = 'revoked' and code like 'DAYD%'`);
ok(cmds.rows.length === 2 && revoked.rows[0].n === 2, 'router told to disable both codes; codes marked cancelled');
await c.reload();
ok((await text(c)).includes('Expired, not used'), 'voucher shows as expired');
const cron2 = await (await fetch(`${B}/api/cron/notify`, { headers: { authorization: 'Bearer e2e-cron-secret' } })).json();
ok(cron2.vouchersExpired === 0, 'running again switches off nothing more');

// 3b. one code for 2 days, when the lodge has the "2 free days" plan's codes
await db.query(`insert into codes (lodge_id, plan_id, code, batch) select lodge_id, plan_id, 'DAYD9', batch from codes where code = 'DAYD1'`);
const twoPlan = (await db.query(`select p.id from plans p join lodges l on l.id = p.lodge_id where l.slug = 'lospino-d' and p.voucher_days = 2`)).rows[0]?.id;
ok(!!twoPlan, 'each lodge with a Day plan has a "2 free days" plan (not for sale)');
await c.goto(`${B}/l/lospino-d`);
ok(!(await text(c)).includes('2 free days'), 'the free plans are not on the lodge page');
await db.query(`insert into codes (lodge_id, plan_id, code, batch) select lodge_id, $1, 'TWOD1', 'E2E' from plans where id = $1`, [twoPlan]);
await lord.goto(`${B}/admin/users/${adaId}?tab=points`);
await lord.fill('input[name=points]', '2000'); await lord.fill('input[name=note]', 'Two-day test');
await lord.getByRole('button', { name: 'Save points' }).click(); await lord.waitForURL(/pts=/);
await checkout(c, 'Day plan', 2);
await c.getByRole('button', { name: 'Pay (pretend)' }).click(); await c.waitForURL(/\/pay\/callback/);
const one2 = await db.query(`select count(*)::int n, sum(o.points_spent)::int pts, max(k.code) code from orders o join codes k on k.id = o.code_id where o.free_with = (select id from orders where reference = $1) and o.status = 'fulfilled'`, [new URL(c.url()).searchParams.get('reference')]);
ok(one2.rows[0].n === 1 && one2.rows[0].pts === 2000 && one2.rows[0].code === 'TWOD1', 'one code, 2,000 points: ' + JSON.stringify(one2.rows[0]));
ok((await c.locator('.ticket-code').count()) === 2 && (await text(c)).includes('2 free days') && (await text(c)).includes('Unlimited for 2 days, one code'), 'receipt: plan code plus one 2-day code');
await shot(c, 'receipt-one-code-2-days');
// expired points stop counting
await db.query(`update point_lots set expires_at = now() - interval '1 minute'`);
await c.goto(`${B}/earn`);
ok((await big(c)) === '0' && (await text(c)).includes('Expired after 90 days'), 'an expired lot stops counting and shows in history');
await db.query(`update point_lots set expires_at = now() + interval '90 days'`);

// "Earn more CessPoints" tasks: once each, only after a real purchase
const row = (pg_, title) => pg_.locator('#tasks ~ .list-group').first().locator('.list-row', { hasText: title });
const getBtn = (pg_, title) => row(pg_, title).getByRole('button', { name: /^Get / });
const taskLots = async (id) => (await db.query(`select count(*)::int n, coalesce(sum(points), 0)::int p from point_lots where source = 'task' and customer_id = $1`, [id])).rows[0];
const freshCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const fresh = await register(freshCtx, 'Bola New', 'bola-e2e@test.local', '08055556666');
await fresh.goto(`${B}/earn`);
ok((await text(fresh)).includes('Earn more CessPoints') && (await text(fresh)).includes('Unlocks after your first plan') && !(await fresh.getByRole('button', { name: /^Get / }).count()), 'tasks locked before a first plan');
await c.goto(`${B}/earn`);
ok((await c.locator('#tasks').count()) === 1 && (await row(c, 'Turn on alerts').getByRole('link', { name: 'Turn on' }).count()) === 1 && !(await getBtn(c, 'Install the Cesspro app').count()), 'alerts task: Turn on, and no app button outside the app');
// first plan: Ada already bought, so she can collect it once
const ada0 = await taskLots(adaId);
await getBtn(c, 'Buy your first plan').click(); await c.waitForURL(/pts=/);
ok((await text(c)).includes('+100 CessPoints added') && (await taskLots(adaId)).p === ada0.p + 100 && (await row(c, 'Buy your first plan').innerText()).includes('Done'), 'first plan task: +100 once, then Done');
// email: needs a confirmed email
await db.query(`update customers set email_verified_at = null where id = $1`, [adaId]);
await c.goto(`${B}/earn`);
ok((await row(c, 'Confirm your email').getByRole('link', { name: 'Confirm' }).count()) === 1 && !(await getBtn(c, 'Confirm your email').count()), 'email task: Confirm link while not confirmed');
await db.query(`update customers set email_verified_at = now() where id = $1`, [adaId]);
await c.goto(`${B}/earn`);
await getBtn(c, 'Confirm your email').click(); await c.waitForURL(/pts=/);
ok((await taskLots(adaId)).p === ada0.p + 200 && (await row(c, 'Confirm your email').innerText()).includes('Done'), 'email task: +100 once confirmed');
// 4 weeks in a row: Ada's plans are all recent
ok((await row(c, 'Buy a plan 4 weeks in a row').innerText()).includes('0/4 weeks') && !(await getBtn(c, 'Buy a plan 4 weeks in a row').count()), 'streak task: shows weeks so far, no button yet');
// Bola: one paid order a week for 5 weeks on a 7-day span, but a 3-day gap in the middle breaks the run
const bolaId = (await db.query(`select id from customers where email = 'bola-e2e@test.local'`)).rows[0].id;
const weekPlan = (await db.query(`select id, lodge_id from plans where duration_minutes = 10080 limit 1`)).rows[0];
const addOrder = (daysAgo, i) => db.query(`insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo, status, paid_at, fulfilled_at)
  values ($1, $2, $3, $4, 100000, 'fulfilled', now() - make_interval(days => $5), now() - make_interval(days => $5))`, ['e2e-streak-' + i, bolaId, weekPlan.lodge_id, weekPlan.id, daysAgo]);
// gap case: weeks at 34, 27, (gap: 20 → next at 10), 3 days ago → runs of 14 and ~10 days
for (const [i, d] of [[1, 34], [2, 27], [3, 10], [4, 3]]) await addOrder(d, i);
await fresh.goto(`${B}/earn`);
ok(!(await getBtn(fresh, 'Buy a plan 4 weeks in a row').count()) && (await row(fresh, 'Buy a plan 4 weeks in a row').innerText()).includes('2/4 weeks'), 'streak: a gap over 2 days breaks the run');
await addOrder(19, 5); // fills the gap: 34 → now is one run
await fresh.goto(`${B}/earn`);
const b0 = await taskLots(bolaId);
await getBtn(fresh, 'Buy a plan 4 weeks in a row').click();
await fresh.waitForURL(/pts=/);
ok((await taskLots(bolaId)).p === b0.p + 200 && (await row(fresh, 'Buy a plan 4 weeks in a row').innerText()).includes('Done'), 'streak: 4 weeks covered pays 200 once');
// a saved phone that alerts can't reach (made-up subscription): no points
await db.query(`insert into push_subscriptions (customer_id, endpoint, p256dh, auth) values ($1, 'https://fcm.googleapis.com/fcm/send/e2e-fake', 'BAbc', 'xyz')`, [adaId]);
await c.goto(`${B}/earn`);
const lotsBefore = (await taskLots(adaId)).n;
await getBtn(c, 'Turn on alerts').click(); await c.waitForURL(/pts=/);
ok((await text(c)).includes('Alerts are not reaching this phone yet') && (await taskLots(adaId)).n === lotsBefore, 'alerts that never arrive earn nothing');
await db.query(`delete from push_subscriptions where endpoint like '%e2e-fake'`);
// inside the installed app: collect once, even with two taps at the same moment
const appCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await cctx.storageState() });
await appCtx.addInitScript(() => { const m = window.matchMedia.bind(window); window.matchMedia = (q) => (q.includes('standalone') ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false } : m(q)); });
const a1 = await appCtx.newPage(), a2 = await appCtx.newPage();
await a1.goto(`${B}/earn`); await a2.goto(`${B}/earn`);
const before2 = Number((await big(a1)).replace(/,/g, ''));
const appBefore = await taskLots(adaId);
await Promise.all([getBtn(a1, 'Install the Cesspro app').click(), getBtn(a2, 'Install the Cesspro app').click()]);
await Promise.all([a1.waitForURL(/pts=/), a2.waitForURL(/pts=/)]);
const appLots = await taskLots(adaId);
ok(appLots.n === appBefore.n + 1 && appLots.p === appBefore.p + 100, 'app task paid once: ' + JSON.stringify(appLots));
await a1.goto(`${B}/earn`);
ok(Number((await big(a1)).replace(/,/g, '')) === before2 + 100 && (await text(a1)).includes('Bonus: install the cesspro app') && !(await getBtn(a1, 'Install the Cesspro app').count()), 'app task: +100, in history, done');
await a1.addStyleTag({ content: '.app-tabs, nextjs-portal { display: none !important }' });
await a1.locator('#tasks ~ .list-group').first().screenshot({ path: '/tmp/e2e/earn-tasks-list.png' });
await shot(a1, 'earn-tasks');
await db.query(`delete from orders where reference like 'e2e-streak-%'`);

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
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15';
const wa = await fetch(`${B}/r/${code.toLowerCase()}`, { redirect: 'manual', headers: { 'user-agent': MAC } });
const waBody = await wa.text();
ok(wa.status === 200 && waBody.includes('whatsapp://send?phone=2347052313456&amp;text=') && waBody.includes('https://web.whatsapp.com/send?phone=2347052313456&amp;text=')
  && waBody.includes('Use WhatsApp Web') && !waBody.includes('<script') && decodeURIComponent(waBody).includes(`Ambassador code: ${code}`),
  'computer: buttons for the WhatsApp app and WhatsApp Web, code in the message, nothing opens by itself');
// phones: open the WhatsApp app itself, not WhatsApp's web page
const phoneGet = async (ua) => { const r = await fetch(`${B}/r/${code}`, { redirect: 'manual', headers: { 'user-agent': ua } }); return { status: r.status, body: await r.text() }; };
const andr = await phoneGet('Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36');
ok(andr.status === 200 && andr.body.includes('intent://send?phone=2347052313456&amp;text=') && andr.body.includes('scheme=whatsapp') && andr.body.includes('browser_fallback_url=https%3A%2F%2Fwa.me') && decodeURIComponent(andr.body).includes(`Ambassador code: ${code}`), 'Android: opens the WhatsApp app, wa.me only as fallback');
const iph = await phoneGet('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1');
ok(iph.status === 200 && iph.body.includes('whatsapp://send?phone=2347052313456&amp;text=') && iph.body.includes('Chat on the web') && decodeURIComponent(iph.body).includes(`Ambassador code: ${code}`), 'iPhone: opens the WhatsApp app, with a web link if it has none');
const ig = await phoneGet('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0');
ok(ig.body.includes('>Open WhatsApp</a>'), 'inside another app: an Open WhatsApp button to tap');
const bad = await fetch(`${B}/r/NOSUCHCODE`, { redirect: 'manual', headers: { 'user-agent': MAC } });
const badBody = await bad.text();
ok(badBody.includes('whatsapp://send') && !decodeURIComponent(badBody).includes('Ambassador code'), 'an unknown code opens WhatsApp without a code');
const clicks = await db.query('select sum(clicks)::int n from ambassador_click_days');
ok(clicks.rows[0].n === 4, 'every opening counted (computer, Android, iPhone, in-app), the unknown code not counted');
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
