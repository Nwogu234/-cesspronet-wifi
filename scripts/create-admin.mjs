// Create or reset an admin login.
//   DATABASE_URL=... node scripts/create-admin.mjs "Full Name" email@example.com owner
// The password is typed at the prompt, so it never lands in shell history. Role is "owner" or "admin".
import bcrypt from 'bcryptjs';
import pg from 'pg';
import readline from 'node:readline/promises';

const [name, email, role = 'admin'] = process.argv.slice(2);
if (!name || !email || !['owner', 'admin'].includes(role)) {
  console.error('Usage: node scripts/create-admin.mjs "Full Name" email@example.com owner|admin');
  process.exit(1);
}
let password = process.env.ADMIN_PASSWORD;
if (!password) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question('Password (at least 10 characters): ');
  rl.close();
}
if (!password || password.length < 10) { console.error('Password too short.'); process.exit(1); }

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'require' ? { rejectUnauthorized: false } : undefined,
});
await client.connect();
await client.query(
  `insert into admins (full_name, email, password_hash, role) values ($1, lower($2), $3, $4)
   on conflict (email) do update set full_name = excluded.full_name, password_hash = excluded.password_hash, role = excluded.role, active = true`,
  [name, email, await bcrypt.hash(password, 12), role]);
await client.end();
console.log(`Admin ${email} saved as ${role}.`);
