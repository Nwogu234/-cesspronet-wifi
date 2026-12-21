// Runs at build time (see package.json "build"). Applies db/migrations/*.sql once each, in name order.
// Optional, controlled by environment variables:
//   SEED_DEMO=1                      load db/seed-demo.sql once (made-up plans and codes, test sites only)
//   BOOTSTRAP_ADMIN_EMAIL/_PASSWORD  create the first owner login, only while no admin exists
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) { console.log('migrate: DATABASE_URL not set, skipping'); process.exit(0); }
const client = new pg.Client({ connectionString: url, ssl: process.env.DATABASE_SSL === 'require' ? { rejectUnauthorized: false } : undefined });
await client.connect();
// Everything runs in ONE transaction with a transaction-level lock. DATABASE_URL is Neon's pooled
// (PgBouncer, transaction mode) address, where a session lock (pg_advisory_lock) is never released:
// it stays on the pooled server connection and the next build waits for it forever.
let open = false;
try {
  await client.query('begin');
  open = true;
  await client.query("select pg_advisory_xact_lock(hashtext('cesspronet-migrate-tx'))");
  await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await client.query('select name from schema_migrations')).rows.map((r) => r.name));
  const apply = async (name, file) => {
    if (done.has(name)) return;
    await client.query(fs.readFileSync(file, 'utf8'));
    await client.query('insert into schema_migrations (name) values ($1)', [name]);
    console.log('migrate: applied', name);
  };
  const dir = path.join(process.cwd(), 'db', 'migrations');
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await apply(f, path.join(dir, f));
  if (process.env.SEED_DEMO === '1') await apply('seed-demo', path.join(process.cwd(), 'db', 'seed-demo.sql'));

  const email = process.env.BOOTSTRAP_ADMIN_EMAIL, password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (email && password && password.length >= 10) {
    const n = (await client.query('select count(*)::int n from admins')).rows[0].n;
    if (n === 0) {
      await client.query(`insert into admins (full_name, email, password_hash, role) values ($1, lower($2), $3, 'owner')`,
        [process.env.BOOTSTRAP_ADMIN_NAME ?? 'Owner', email, await bcrypt.hash(password, 12)]);
      console.log('migrate: created first owner login for', email);
    }
  }
  await client.query('commit');
  open = false;
} finally {
  if (open) await client.query('rollback').catch(() => {});
  await client.end();
}
