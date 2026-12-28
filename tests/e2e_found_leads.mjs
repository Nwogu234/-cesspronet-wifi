// Found-online leads (docs/found-leads.md): a leads-only agent key adds leads and nothing else; bad, old and repeat
// posts are skipped; nobody can copy a reply before someone allowed to OK leads marks it OK; steps to a normal lead;
// closed leads deleted after 90 days by the daily cron.
// Needs a fresh demo DB with owner@test.local / ownerpass123 (owner) and admin@test.local / adminpass123 (admin),
// AGENT_API_ENABLED=1, CRON_SECRET=localcron, DATABASE_URL in the environment, and the site on :3111.
// Optional SHOTS=<folder> saves pictures.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111';
const SHOTS = process.env.SHOTS;
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const sql = (s) => execFileSync('psql', [process.env.DATABASE_URL, '-Atc', s], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const call = (path, key, body) => fetch(`${B}${path}`, { method: body ? 'POST' : 'GET',
  headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
async function submit(p, name, scope = p) {
  const before = p.url();
  await scope.getByRole('button', { name, exact: true }).first().click();
  await p.waitForURL((u) => u.toString() !== before, { timeout: 15000 }).catch(() => {});
  await p.waitForLoadState('networkidle');
}
async function login(ctx, email, pw) {
  const p = await ctx.newPage();
  await p.goto(`${B}/admin/login`); await p.fill('#email', email); await p.fill('#password', pw);
  await p.getByRole('button', { name: 'Log in' }).click(); await p.waitForURL(/\/admin$/);
  return p;
}
const browser = await chromium.launch();
const own = await login(await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 }), 'owner@test.local', 'ownerpass123');

// --- Team: agent with a leads-only key
await own.goto(`${B}/admin/team`);
await own.fill('input[name=name]', 'Muse'); await submit(own, 'Make agent account');
await submit(own, 'Make a leads-only key');
const lk = (await own.textContent('.note.warn code'))?.trim();
ok(/^cag_/.test(lk ?? ''), 'leads-only key shown once');
ok((await own.textContent('body')).includes('leads only'), 'Team shows the key is leads only');
if (SHOTS) await own.locator('.card', { hasText: 'Muse' }).last().screenshot({ path: `${SHOTS}/3-team-muse-key.png` });

for (const path of ['/api/agent/routers', '/api/agent/stock', '/api/agent/alerts', '/api/agent/commands'])
  ok((await call(path, lk)).status === 403, `leads-only key refused on ${path}`);

const lead = (o) => ({ service: 'starlink', who: 'Ada Hotels Nsukka', town: 'Nsukka', state: 'Enugu', posted_on: day(2),
  need: 'Who installs Starlink in Nsukka? Our hotel needs fast internet for guests.', source_url: 'https://www.facebook.com/groups/123/posts/456/',
  source_group: 'Enugu Business Owners', draft_reply: 'Hello Ada, Cesspro Networks installs Starlink in Enugu State. We can visit this week. Can we send you a quote?', ...o });
let r = await call('/api/agent/leads', lk, { leads: [
  lead({}),
  lead({ service: 'cctv', who: '@obi_shop', town: 'Enugu', need: 'Need CCTV for my shop, 4 cameras', source_url: 'https://x.com/obi_shop/status/99', source_group: 'X', posted_on: day(5),
    draft_reply: 'Hi Obi, we fit CCTV in Enugu. Four cameras with phone viewing is a common setup. Want a price?' }),
  lead({ source_url: 'https://m.facebook.com/groups/123/posts/456?utm_source=x&fbclid=abc' }), // same post again
  lead({ source_url: 'http://example.com/a' }),                                                 // not https
  lead({ source_url: 'https://example.com/old', posted_on: day(45) }),                          // too old
  lead({ service: 'pizza', source_url: 'https://example.com/p' }),                              // unknown service
] });
let j = await r.json();
ok(r.status === 201 && j.added === 2 && j.duplicates === 1 && j.skipped.length === 3, `adds 2, 1 duplicate, 3 skipped (${JSON.stringify(j)})`);
ok(!JSON.stringify(j).includes('Ada'), 'reply does not echo lead details');
ok((await call('/api/agent/leads', lk, { leads: Array.from({ length: 51 }, () => lead({})) })).status === 400, 'more than 50 a call refused');
ok((await call('/api/agent/leads', 'cag_' + 'x'.repeat(43), { leads: [lead({})] })).status === 401, 'wrong key refused');

// --- Found online: owner not yet allowed to OK
await own.goto(`${B}/admin/found-leads`);
let body = await own.textContent('body');
ok(body.includes('Ada Hotels Nsukka') && body.includes('@obi_shop'), 'both leads listed');
ok(body.indexOf('Ada Hotels Nsukka') < body.indexOf('@obi_shop'), 'Starlink first');
ok(await own.getByRole('button', { name: 'Copy reply' }).count() === 0, 'no Copy reply before OK');
ok(await own.getByRole('button', { name: 'OK to reply', exact: true }).count() === 0, 'no OK button without permission');
ok(body.includes("can't OK leads"), 'says who can OK');
ok((await own.textContent('.admin-shell')).includes('Found online'), 'menu tab Found online');
if (SHOTS) await own.screenshot({ path: `${SHOTS}/1-found-online-to-check.png`, fullPage: true });

// a plain admin cannot switch the permission on (Team is Lord admin only)
const adm = await login(await browser.newContext(), 'admin@test.local', 'adminpass123');
await adm.goto(`${B}/admin/team`);
ok(!(await adm.textContent('body')).includes('Can OK found leads'), 'plain admin cannot give OK permission');

// owner lets themselves OK leads
await own.goto(`${B}/admin/team`);
await submit(own, 'Can OK found leads', own.locator('.card', { hasText: 'Owner Test' }));
ok((await own.textContent('body')).includes('can OK found leads'), 'Team switch on');

await own.goto(`${B}/admin/found-leads`);
const ada = own.locator('details', { hasText: 'Ada Hotels Nsukka' });
await submit(own, 'OK to reply', ada);
ok((await own.textContent('body')).includes('OK to reply. Open the post'), 'OKed');
ok(await own.locator('details', { hasText: 'Ada Hotels Nsukka' }).getByRole('button', { name: 'Copy reply' }).count() === 1, 'Copy reply after OK');
ok(await own.locator('details', { hasText: '@obi_shop' }).getByRole('button', { name: 'Copy reply' }).count() === 0, 'other lead still no Copy reply');
ok(sql(`select ok_by is not null from found_leads where who = 'Ada Hotels Nsukka'`) === 't', 'who OKed is recorded');
if (SHOTS) await own.screenshot({ path: `${SHOTS}/2-found-online-ok.png`, fullPage: true });

// database refuses a reply step without an OK
let refused = false;
try { sql(`update found_leads set status = 'replied' where who = '@obi_shop'`); } catch { refused = true; }
ok(refused, 'database refuses Replied without OK');

await submit(own, 'I replied', own.locator('details', { hasText: 'Ada Hotels Nsukka' }));
await own.goto(`${B}/admin/found-leads?status=replied`);
await own.fill('input[name=phone]', '08030000000');
await submit(own, 'Make it a lead', own.locator('details', { hasText: 'Ada Hotels Nsukka' }));
body = await own.textContent('body');
ok(own.url().includes('/admin/leads') && body.includes('Ada Hotels Nsukka') && body.includes('Found online'), 'became a normal lead tagged Found online');

// plain admin can close but not OK
await adm.goto(`${B}/admin/found-leads`);
ok(await adm.getByRole('button', { name: 'OK to reply', exact: true }).count() === 0, 'plain admin sees no OK button');
await submit(adm, 'Not a fit', adm.locator('details', { hasText: '@obi_shop' }));
ok(sql(`select status from found_leads where who = '@obi_shop'`) === 'not_fit', 'Not a fit closes it');

// phone view picture
if (SHOTS) {
  const ph = await login(await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true }), 'owner@test.local', 'ownerpass123');
  await call('/api/agent/leads', lk, { leads: [lead({ who: 'Chinedu Solar Hunt', service: 'solar_install', town: 'Nsukka', need: 'Need 5kVA solar for my house, who can install?',
    source_url: 'https://www.nairaland.com/123/solar', source_group: 'Nairaland', draft_reply: 'Hello Chinedu, Cesspro installs solar in Nsukka. A 5kVA setup can run lights, fans and a fridge. Can we visit to check your house?' })] });
  await ph.goto(`${B}/admin/found-leads`);
  await ph.screenshot({ path: `${SHOTS}/4-found-online-phone.png`, fullPage: true });
}

// 30-day auto-close and 90-day clean-up
sql(`update found_leads set closed_at = now() - interval '91 days' where who = '@obi_shop'`);
sql(`update found_leads set updated_at = now() - interval '31 days' where who = 'Chinedu Solar Hunt'`);
r = await fetch(`${B}/api/cron/notify`, { headers: { authorization: 'Bearer localcron' } });
ok(sql(`select count(*) from found_leads where who = '@obi_shop'`) === '0', `closed lead deleted after 90 days (cron ${r.status})`);
if (SHOTS) ok(sql(`select status || ' ' || (closed_at is not null) from found_leads where who = 'Chinedu Solar Hunt'`) === 'not_fit true', 'untouched lead closes by itself after 30 days');
ok(Number(sql(`select count(*) from activity_log where kind = 'lead' and summary like '%found lead%'`)) >= 3, 'Activity records found-lead steps');

// a full key still works for router reads, and a new key stops the leads-only one
await own.goto(`${B}/admin/team`); await submit(own, 'Make a new full key');
const fk = (await own.textContent('.note.warn code'))?.trim();
ok((await call('/api/agent/leads', lk, { leads: [lead({})] })).status === 401, 'old leads-only key stops');
ok((await call('/api/agent/routers', fk)).status === 200, 'full key reads routers as before');
await browser.close();
