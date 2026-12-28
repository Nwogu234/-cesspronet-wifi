// Staff alerts: Team switches, lead email without contact details, quiet router found by the quick check (Upstash only)
// and "back" after a report, stuck payments, daily cap, security alerts hidden from others and from agents, 7am summary.
// Needs a fresh demo DB (owner@test.local / ownerpass123, PAYMENT_MODE=fake, AGENT_API_ENABLED=1, CRON_SECRET=localcron),
// tests/fake_upstash_resend.mjs on :3999 and the site on :3111 using it (see that file). Run in the day (7am to 10pm
// Lagos time): at night non-urgent alerts wait for the summary on purpose.
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import pg from 'pg';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111', F = 'http://localhost:3999';
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const sent = async () => (await fetch(`${F}/sent`)).json();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await fetch(`${F}/reset`);
async function submit(p, name) {
  const before = p.url();
  await p.getByRole('button', { name }).first().click();
  await p.waitForURL((u) => u.toString() !== before, { timeout: 15000 }).catch(() => {});
  await p.waitForLoadState('networkidle');
}
const browser = await chromium.launch();

// 1. Owner switches alert emails on for themself on the Team page.
const own = await (await browser.newContext()).newPage();
await own.goto(`${B}/admin/login`); await own.fill('#email', 'owner@test.local'); await own.fill('#password', 'ownerpass123');
await own.getByRole('button', { name: 'Log in' }).click(); await own.waitForLoadState('networkidle');
await own.goto(`${B}/admin/alerts`);
ok((await own.textContent('body')).includes('nobody yet'), 'alerts page: nobody gets emails at first');
await own.goto(`${B}/admin/team`);
await own.getByRole('button', { name: 'Send alert emails' }).first().click(); await own.waitForLoadState('networkidle');
ok((await own.textContent('body')).includes('Alert emails on for'), 'team page: alert emails switched on');
ok((await one(`select gets_alerts, gets_security_alerts from admins where email = 'owner@test.local'`)).gets_alerts === true, 'db: gets_alerts on, security still off');

// 2. A lead: the email names the service and area only.
const pub = await (await browser.newContext()).newPage();
await pub.goto(`${B}/#quote`);
await pub.fill('input[name=name]', 'Ada Lead'); await pub.fill('input[name=phone]', '08035550101');
await pub.fill('input[name=location]', 'Nsukka'); await pub.locator('input[name=services]').first().check();
await pub.locator('textarea[name=message]').fill('Secret message text');
await pub.locator('form:has(input[name=website]) button').last().click(); await pub.waitForLoadState('networkidle');
await wait(500);
let mails = await sent();
const lead = mails.find((m) => m.subject.startsWith('New lead'));
ok(lead && lead.to.includes('owner@test.local'), 'lead email sent to the owner: ' + (lead?.subject ?? 'none'));
ok(lead && !/08035550101|Ada Lead|Secret message/.test(lead.subject + lead.text), 'lead email has no name, phone or message');
ok(lead && lead.text.includes('/admin/leads'), 'lead email links to Leads');

// 3. Quiet router: OKC has a router last seen 2 hours ago. The quick check reads Upstash only, then raises it once.
const token = 'cra_' + crypto.randomBytes(24).toString('base64url');
const hash = crypto.createHash('sha256').update(token).digest('hex');
const r = await one(`insert into routers (lodge_id, agent_token_hash, token_created_at, last_seen_at)
  select id, $1, now(), now() - interval '2 hours' from lodges where name = 'OKC Lodge'
  on conflict (lodge_id) do update set agent_token_hash = $1, last_seen_at = now() - interval '2 hours', offline_alerted_at = null returning id`, [hash]);
await fetch(`${F}/hset/al:seen/${r.id}/${Math.floor(Date.now() / 1000) - 7200}`);
await fetch(`${F}/del/al:tick`);
await fetch(`${B}/api/router/poll`, { headers: { authorization: `Bearer ${token}` } }); await wait(1500);
let off = await one(`select count(*)::int n from alerts where kind = 'router_offline'`);
ok(off.n === 1, 'quick check raised "not reporting" once');
await fetch(`${F}/del/al:tick`);
await fetch(`${B}/api/router/poll`, { headers: { authorization: `Bearer ${token}` } }); await wait(1500);
ok((await one(`select count(*)::int n from alerts where kind = 'router_offline'`)).n === 1, 'second check: no repeat');
mails = await sent();
ok(mails.some((m) => m.subject === 'OKC Lodge router not reporting' && /not reported since \d/.test(m.text)), 'offline email says since when');
const rep = await fetch(`${B}/api/router/report`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{"identity":"okc"}' });
await wait(1500);
ok(rep.ok && (await one(`select count(*)::int n from alerts where kind = 'router_back'`)).n === 1, 'report after quiet: one "back" alert');
ok((await one(`select offline_alerted_at from routers where id = $1`, [r.id])).offline_alerted_at === null, 'router marked reporting again');

// 4. Stuck payments: 5 unfinished checkouts at OKC in the last hour and none paid, then one more checkout.
const cust = await one(`insert into customers (full_name, phone, password_hash, consent_at) values ('Stuck Buyer', '08035550199', 'x', now()) returning id`);
for (let i = 0; i < 5; i++) {
  await db.query(`insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo, fee_kobo, status, created_at)
    select 'STUCK-' || $1, $2, p.lodge_id, p.id, p.price_kobo, 0, 'abandoned', now() - interval '20 minutes'
      from plans p join lodges l on l.id = p.lodge_id where l.name = 'OKC Lodge' and p.active limit 1`, [i, cust.id]);
}
await db.query(`insert into codes (lodge_id, plan_id, code, batch) select p.lodge_id, p.id, 'ALRT' || left(md5(p.id::text), 6) || g, 'E2E-ALERTS'
  from plans p join lodges l on l.id = p.lodge_id, generate_series(1, 3) g where l.name = 'OKC Lodge' and p.active`);
const buyer = await (await browser.newContext()).newPage();
const n = Date.now();
await buyer.goto(`${B}/register?next=/l/okc-lodge`);
await buyer.fill('input[name=name]', 'Real Buyer'); await buyer.fill('input[name=phone]', '080' + String(n).slice(-8));
if (await buyer.$('input[name=email]')) await buyer.fill('input[name=email]', `b${n}@example.com`);
await buyer.fill('input[name=password]', 'buyerpass123'); await buyer.locator('input[name=consent]').check().catch(() => {});
await buyer.locator('form button').last().click(); await buyer.waitForLoadState('networkidle');
await buyer.goto(`${B}/l/okc-lodge`);
await buyer.getByRole('button', { name: /^Buy/ }).first().click();
await buyer.getByRole('button', { name: /^Pay ₦/ }).click(); await buyer.waitForLoadState('networkidle'); await wait(500);
const stuck = await one(`select urgent, email_status from alerts where kind = 'payments_stuck'`);
ok(stuck?.urgent === true && stuck?.email_status === 'sent', 'stuck payments raised, urgent, emailed');

// 5. Daily cap: with 20 alert emails already sent today, the next one is listed but not emailed.
await db.query(`insert into alerts (kind, title, body, email_status, emailed_at) select 'lead', 'filler', 'x', 'sent', now() from generate_series(1, 20)`);
await pub.goto(`${B}/#quote`);
await pub.fill('input[name=name]', 'Second Lead'); await pub.fill('input[name=phone]', '08035550102');
await pub.locator('input[name=services]').first().check();
await pub.locator('form:has(input[name=website]) button').last().click(); await pub.waitForLoadState('networkidle'); await wait(500);
ok((await one(`select email_status from alerts where kind = 'lead' and title <> 'filler' order by created_at desc limit 1`)).email_status === 'capped', 'over the daily cap: listed, not emailed');
await db.query(`delete from alerts where title = 'filler'`);

// 6. Security alerts: hidden from people without the switch, and from agents.
await db.query(`insert into alerts (kind, title, body, audience, email_status) values ('unpaid_code', 'SECRET-SEC code with no sale', 'x', 'security', 'waiting')`);
await own.goto(`${B}/admin/alerts`);
let body = await own.textContent('body');
ok(!body.includes('SECRET-SEC') && body.includes('Owner'), 'alerts page: security alert hidden, recipients listed');
await own.goto(`${B}/admin/team`);
await own.getByRole('button', { name: 'Send security alerts' }).first().click(); await own.waitForLoadState('networkidle');
await own.goto(`${B}/admin/alerts`);
ok((await own.textContent('body')).includes('SECRET-SEC'), 'with security alerts on: shown');
await own.goto(`${B}/admin/team`);
await own.fill('input[name=name]', 'Muse'); await submit(own, 'Make agent account');
await submit(own, 'Make a full key');
const key = (await own.textContent('.note.warn code'))?.trim();
const ag = await fetch(`${B}/api/agent/alerts`, { headers: { authorization: `Bearer ${key}` } });
const list = (await ag.json()).alerts ?? [];
ok(ag.ok && list.length > 0 && list.every((a) => a.kind !== 'unpaid_code'), `agent sees ${list.length} team alerts, no security ones`);
ok((await fetch(`${B}/api/agent/alerts`)).status === 401, 'agent alerts need a key');

// 7. Morning summary: needs the cron secret; sends the summary and marks waiting alerts as summarised.
ok((await fetch(`${B}/api/cron/alerts`)).status === 401, 'summary needs the cron secret');
await db.query(`insert into alerts (kind, title, body, email_status) values ('low_stock', 'Night stock alert', 'x', 'waiting')`);
await fetch(`${F}/reset`);
const sum = await fetch(`${B}/api/cron/alerts`, { headers: { authorization: 'Bearer localcron' } });
mails = await sent();
const morning = mails.find((m) => m.subject === 'Cesspro morning summary');
ok(sum.ok && morning && morning.text.includes('Night stock alert') && morning.text.includes('plans sold'), 'summary emailed with the overnight alert');
ok(mails.some((m) => m.subject === 'Cesspro security alerts overnight' && m.text.includes('SECRET-SEC')), 'security summary to security recipients only');
ok((await one(`select count(*)::int n from alerts where email_status = 'waiting'`)).n === 0, 'waiting alerts marked as summarised');
ok(mails.every((m) => !/\b\d{8}\b/.test(m.text)), 'no 8-digit codes in any email');

await browser.close(); await db.end();
