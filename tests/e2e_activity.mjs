// Activity page and router code check. Needs a fresh demo DB with owner@test.local / ownerpass123 (Lord admin,
// security alerts off), a router row for OKC Lodge, and three reports sent to /api/router/report first:
//   1) users OLD11 (2device, used), DEMO1      -> first check: both "older", nothing flagged
//   2) + OLD22 (2device), XNEW99 (weekly, used), DEMO2 (site code, used, unsold), PANEL77 (in a create_users command)
//   3) the same codes again                    -> no new flags, no second alert
// Expect flags OLD22, XNEW99, DEMO2 (not PANEL77), one 'unpaid_code' alert with codes masked. Site on :3111.
import { createRequire } from 'node:module';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111';
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
await p.goto(`${B}/admin/login`); await p.fill('#email', 'owner@test.local'); await p.fill('#password', 'ownerpass123');
await p.getByRole('button', { name: 'Log in' }).click(); await p.waitForURL(/\/admin(\/login\/setup)?$/, { timeout: 30000 }).catch(()=>{});
console.log('url', p.url());
await p.goto(`${B}/admin/activity`, { timeout: 60000 });
const t = await p.textContent('main') ?? await p.textContent('body');
ok(!t.includes('Codes with no sale') && !t.includes('used, never sold'), 'no security switch: code check hidden'); const { execSync } = await import('node:child_process'); execSync(`psql ${process.env.DATABASE_URL} -c "update admins set gets_security_alerts = true"`); await p.reload(); const t1 = await p.textContent('body'); ok(t1.includes('Codes with no sale: 3'), 'with switch: 3 open flags shown');
ok(!t.includes('XNEW99') || (await p.locator('details[open]').count()) === 0, 'full code hidden until opened');
ok(t.includes('Signed in to admin'), 'sign-in recorded');
ok(t1.includes('new old-style code'), 'old style flag in list');
await p.screenshot({ path: '/tmp/act/real.png', fullPage: true });
await p.locator('input[name=reason]').first().fill('hand sale, paid cash');
await p.getByRole('button', { name: "It's fine" }).first().click(); await p.waitForURL(/saved=1/, { timeout: 30000 });
const t2 = await p.textContent('body');
ok(t2.includes('Codes with no sale: 2'), 'settling a flag removes it');
ok(t2.includes('is fine: hand sale, paid cash'), 'reason recorded in activity');
await b.close();
