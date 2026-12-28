// Agent accounts: a Lord admin makes the account and a key on Team; the key reads /api/agent/* with codes,
// MACs and IPs masked; a new key stops the old; Stop key and Switch off work; bad keys and rate limit refused.
// Needs a fresh demo DB with owner@test.local / ownerpass123, no TOTP_KEY, AGENT_API_ENABLED=1, one router row
// with a user "12345678" (see the PR), and the site on :3111.
import { createRequire } from 'node:module';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111';
const LODGE = process.env.LODGE;
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const api = (path, key) => fetch(`${B}${path}`, { headers: key ? { authorization: `Bearer ${key}` } : {} });
async function submit(p, name) {
  const before = p.url();
  await p.getByRole('button', { name }).first().click();
  await p.waitForURL((u) => u.toString() !== before, { timeout: 15000 }).catch(() => {});
  await p.waitForLoadState('networkidle');
}
const browser = await chromium.launch();
const p = await (await browser.newContext()).newPage();
await p.goto(`${B}/admin/login`); await p.fill('#email', 'owner@test.local'); await p.fill('#password', 'ownerpass123');
await p.getByRole('button', { name: 'Log in' }).click(); await p.waitForURL(/\/admin$/);
await p.goto(`${B}/admin/team`);
await p.fill('input[name=name]', 'Muse'); await submit(p, 'Make agent account');
ok((await p.textContent('body')).includes('Agent account Muse made'), 'Lord admin makes agent account');
ok(!(await p.textContent('body')).match(/Muse\s*Lord admin|Muse\s*Admin/), 'agent is not listed as an admin');
await submit(p, 'Make a full key');
const key1 = (await p.textContent('.note.warn code'))?.trim();
ok(/^cag_[A-Za-z0-9_-]{43}$/.test(key1 ?? ''), 'key shown once on the page');
ok(!p.url().includes('cag_'), 'key never in the address bar');

let r = await api('/api/agent/routers', key1); const routers = await r.json();
ok(r.status === 200 && Array.isArray(routers.routers), 'agent reads router list');
r = await api(`/api/agent/routers/${LODGE}`, key1); const one = await r.json();
ok(r.status === 200 && one.users[0].user === '…5678' && one.users[0].ros_id === '*1A', 'users masked to last 4, router id kept');
ok(one.sessions[0].mac === '…:EE:FF' && one.sessions[0].address === '….23', 'MAC and IP masked');
ok(!JSON.stringify(one).includes('12345678'), 'full code appears nowhere in the reply');
r = await api('/api/agent/stock', key1); const st = await r.json();
ok(r.status === 200 && st.stock.length > 0 && !JSON.stringify(st).match(/"code"/), 'stock counts only');
r = await api(`/api/agent/commands?lodge=${LODGE}`, key1); ok(r.status === 200, 'command history readable');
ok((await api('/api/agent/routers')).status === 401, 'no key refused');
ok((await api('/api/agent/routers', 'cag_' + 'x'.repeat(43))).status === 401, 'wrong key refused');
ok((await fetch(`${B}/admin`, { headers: { authorization: `Bearer ${key1}` }, redirect: 'manual' })).status !== 200, 'key gives no /admin access');

// new key stops the old
await p.goto(`${B}/admin/team`); await submit(p, 'Make a new full key');
const key2 = (await p.textContent('.note.warn code'))?.trim();
ok(key2 && key2 !== key1, 'second key made');
ok((await api('/api/agent/routers', key1)).status === 401, 'old key stops when a new one is made');
ok((await api('/api/agent/routers', key2)).status === 200, 'new key works');
// rate limit: 60 a minute (about 7 calls already made with key2? only 1)
let last = 0; for (let i = 0; i < 60; i++) last = (await api('/api/agent/stock', key2)).status;
ok(last === 429, 'more than 60 calls a minute refused');
// stop key, switch off
await p.goto(`${B}/admin/team`); await submit(p, 'Stop key');
ok((await api('/api/agent/routers', key2)).status === 401, 'Stop key works at once');
await submit(p, 'Make a full key'); const key3 = (await p.textContent('.note.warn code'))?.trim();
ok((await api('/api/agent/routers', key3)).status === 200, 'key 3 works');
await p.goto(`${B}/admin/team`); await submit(p, 'Switch off agent');
ok((await api('/api/agent/routers', key3)).status === 401, 'switched-off agent refused');
ok((await p.textContent('body')).includes('calls in the last day'), 'Team shows agent activity');
await browser.close();
