// Run right after tests/e2e_team.mjs, with DATABASE_URL set to the same test DB. Clears the login-attempt log first.
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import pg from 'pg';
const require = createRequire('/opt/node22/lib/node_modules/');
const { chromium } = require('playwright');
const B = 'http://localhost:3111';
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const db = new pg.Client(process.env.DATABASE_URL); await db.connect();
await db.query('delete from admin_login_attempts');
// an email-style token (created_by null) for an admin-linked account must not work
const tok = crypto.randomBytes(16).toString('hex');
await db.query(`insert into customer_tokens (customer_id, kind, token_hash, email, expires_at) select id, 'reset_password', encode(sha256($1::bytea),'hex'), email, now()+interval '1 hour' from customers where email='paschal@test.local'`, [tok]);
const b = await chromium.launch(); let p = await (await b.newContext()).newPage();
await p.goto(`${B}/reset-password?t=${tok}`); const t1 = await p.textContent('body');
ok(!(await p.$('input[name=password2]')), 'email reset link refused for admin account');
// Bob (Lord) makes a team reset link
p = await (await b.newContext()).newPage();
await p.goto(`${B}/admin/login`); await p.fill('#email', 'bob@test.local'); await p.fill('#password', 'bobpassword12');
await p.getByRole('button', { name: 'Log in' }).click(); await p.waitForURL(/\/admin$/);
await p.goto(`${B}/admin/team`);
await p.locator('.card', { hasText: 'Paschal Test' }).getByRole('button', { name: 'Password reset link' }).click(); await p.waitForURL(/link=/);
const link = await p.textContent('code'); ok(link?.includes('/reset-password?t='), 'Lord admin gets a reset link');
const q = await (await b.newContext()).newPage(); await q.goto(link);
await q.fill('input[name=password]', 'brandnewpass99'); await q.fill('input[name=password2]', 'brandnewpass99');
await q.getByRole('button', { name: 'Save new password' }).click(); await q.waitForURL((u) => !u.pathname.startsWith('/reset-password'));
ok(q.url().includes('/profile'), 'team reset link sets a new password: ' + q.url());
const r = await (await b.newContext()).newPage(); await r.goto(link); ok(!(await r.$('input[name=password2]')), 'link works once only');
await b.close(); await db.end();
