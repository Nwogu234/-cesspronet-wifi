import 'server-only';
import { one, q } from './db';

// Wrong-password limit shared by the customer login and the admin login.
// Keys: "customer:<id>" for an existing customer account (so email and phone share one counter,
// and /login and /admin share it for an admin-linked account), otherwise what was typed.
export const MAX_FAILS = 5;
const WINDOW = "interval '15 minutes'";

export async function tooManyFails(keys: string[]): Promise<boolean> {
  if (keys.length === 0) return false;
  const r = await one<{ n: number }>(
    `select coalesce(max(n), 0)::int n from (
       select count(*) n from admin_login_attempts where who = any($1) and not ok and at > now() - ${WINDOW} group by who) t`, [keys]);
  return (r?.n ?? 0) >= MAX_FAILS;
}

export async function recordAttempt(keys: string[], ok: boolean): Promise<void> {
  for (const k of new Set(keys)) await q('insert into admin_login_attempts (who, ok) values ($1, $2)', [k, ok]);
  await q(`delete from admin_login_attempts where at < now() - interval '1 day'`);
}
