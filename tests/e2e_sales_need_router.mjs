// Codes are on sale only at lodges whose router is on the panel (CLEMENCE, 27 Dec). Page shows Sold out and a plain
// note; checkout refuses on the server even when the form is posted anyway; a lodge with a router keeps selling.
// Needs a demo DB where BGL New has no router key but has a plan with codes (BGL_PLAN), OKC Lodge has a router key and
// stock (OKC_PLAN), and the site on :3111 with no Paystack key (so a real checkout stops at "payment unavailable").
import { createRequire } from 'node:module';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111';
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const browser = await chromium.launch();
const p = await (await browser.newContext()).newPage();
await p.goto(`${B}/l/bgl-new`);
let body = await p.textContent('body');
ok(body.includes('not connected yet') && body.includes('Sold out') && !(await p.getByRole('button', { name: /^Buy/ }).count()), 'BGL New: shown, sold out, plain note');
await p.goto(`${B}/l/okc-lodge`);
ok((await p.getByRole('button', { name: /^Buy/ }).count()) > 0 && !(await p.textContent('body')).includes('not connected yet'), 'OKC: still on sale');
// Sign up, then try to buy at BGL New by posting the form anyway (the button is disabled on the page).
const n = Date.now();
await p.goto(`${B}/register?next=${encodeURIComponent('/l/bgl-new')}&plan=${process.env.BGL_PLAN}`);
await p.fill('input[name=name]', 'Test Buyer'); await p.fill('input[name=phone]', '080' + String(n).slice(-8));
await p.fill('input[name=email]', `t${n}@example.com`); await p.fill('input[name=password]', 'testpass123');
await p.locator('input[name=consent]').check().catch(() => {});
await p.locator('form button[type=submit], form button').last().click();
await p.waitForURL(/\/l\/bgl-new\?e=/, { timeout: 20000 }).catch(() => {});
ok(p.url().includes('e=no_router'), 'checkout at BGL New refused on the server: ' + p.url().replace(B, ''));
await p.goto(`${B}/l/okc-lodge`);
await p.getByRole('button', { name: /^Buy/ }).first().click();
await p.getByRole('button', { name: /^Pay ₦/ }).click();
await p.waitForLoadState('networkidle');
ok(!p.url().includes('no_router'), 'checkout at OKC passes the router check: ' + p.url().replace(B, '').slice(0, 60));
await browser.close();
