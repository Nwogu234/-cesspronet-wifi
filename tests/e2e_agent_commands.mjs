// Agent commands: allowed kinds only, users by router id, service changes waiting for a Lord admin's Confirm,
// worker-only commands never handed to a router's own check-in. Run after e2e_agent.mjs setup:
// fresh demo DB, no TOTP_KEY, AGENT_API_ENABLED=1, ROUTER_WORKER_TOKEN_SHA256=sha256(WORKER), router row with
// user "12345678" ros_id *1A, site on :3111. LODGE=<lodge id> WORKER=crw_... node tests/e2e_agent_commands.mjs
import { createRequire } from 'node:module';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111', LODGE = process.env.LODGE, WORKER = process.env.WORKER;
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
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
await p.goto(`${B}/admin/team`); await p.fill('input[name=name]', 'Muse2'); await submit(p, 'Make agent account');
await p.locator('.card', { hasText: 'Muse2' }).getByRole('button', { name: 'Make a full key' }).click(); await p.waitForURL(/saved=/);
const key = (await p.textContent('.note.warn code')).trim();
// router key and command history moved to their own tabs in the admin redesign
await p.goto(`${B}/admin/routers/${LODGE}?tab=settings`); await submit(p, /router key/);
const rkey = (await p.textContent('.note.warn code')).trim();
ok(rkey.startsWith('cra_'), 'router key made');

const cmd = (body, method = 'POST', qs = '') => fetch(`${B}/api/agent/routers/${LODGE}/commands${qs}`, {
  method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
let r = await cmd({ kind: 'disable_user', user: '*1A' }); let j = await r.json();
ok(r.status === 202 && j.status === 'queued', 'agent disables a user by router id');
const disableId = j.id;
ok((await cmd({ kind: 'create_users', count: 5 })).status === 403, 'create_users refused for agents');
ok((await cmd({ kind: 'top_up', user: '*1A', add_mb: 100 })).status === 403, 'top_up refused for agents');
ok((await cmd({ kind: 'kick', user: '12345678' })).status === 400, 'a code instead of a router id is refused');
ok((await cmd({ kind: 'kick', user: '*FF' })).status === 404, 'unknown router id refused');
r = await cmd({ kind: 'service_set', service: 'telnet', action: 'disable' }); j = await r.json();
ok(r.status === 202 && j.status === 'queued', 'switching off telnet needs no confirm');
r = await cmd({ kind: 'service_set', service: 'api', action: 'restrict', range: 'mkc' }); j = await r.json();
ok(r.status === 202 && j.status === 'awaiting_confirm', 'limiting api waits for a Lord admin');
const apiId = j.id;
r = await cmd({ kind: 'service_set', service: 'winbox', action: 'disable' }); const winId = (await r.json()).id;
ok((await cmd({ kind: 'service_set', service: 'www-ssl', action: 'disable' })).status === 400, 'www-ssl cannot be switched off');
ok((await cmd({ kind: 'service_set', service: 'dns', action: 'disable' })).status === 400, 'unknown service refused');
ok((await cmd({ kind: 'service_set', service: 'api', action: 'restrict', range: '0.0.0.0/0' })).status === 400, 'free-text range refused');
ok((await cmd(null, 'DELETE', `?id=${winId}`)).status === 200, 'agent cancels its own waiting request');

const report = async (worker) => (await (await fetch(`${B}/api/router/report`, { method: 'POST',
  headers: { authorization: `Bearer ${rkey}`, 'content-type': 'application/json', ...(worker ? { 'x-cesspro-worker': `Bearer ${worker}` } : {}) },
  body: JSON.stringify({ identity: 'test-rtr' }) })).json()).commands;
let got = await report(null);
ok(got.some((c) => c.id === disableId) && !got.some((c) => c.kind === 'service_set'), "router's own check-in gets user commands but never service_set");
got = await report('crw_' + 'x'.repeat(40));
ok(!got.some((c) => c.kind === 'service_set'), 'a wrong worker token gets no service_set');
got = await report(WORKER);
ok(got.length === 1 && got[0].kind === 'service_set' && got[0].payload.service === 'telnet', 'worker gets the telnet change, not the unconfirmed api change');

await p.goto(`${B}/admin/routers/${LODGE}?tab=history`);
ok((await p.textContent('body')).includes('Needs a Lord admin to confirm'), 'router page shows the waiting request');
await submit(p, 'Confirm');
got = await report(WORKER);
ok(got.length === 1 && got[0].id === apiId && got[0].payload.range === 'mkc', 'after Confirm the worker gets the api change');
await browser.close();
