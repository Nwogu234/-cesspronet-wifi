import 'server-only';
import crypto from 'node:crypto';
import { one, q } from './db';
import { emailConfigured, sendAlertEmails } from './email';

const sha = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

async function makeToken(customerId: string, kind: 'verify_email' | 'reset_password', hours: number, email: string | null, createdBy: string | null = null) {
  const token = crypto.randomBytes(32).toString('base64url');
  await q(`insert into customer_tokens (customer_id, kind, token_hash, email, created_by, expires_at)
           values ($1, $2, $3, $4, $6, now() + make_interval(hours => $5))`, [customerId, kind, sha(token), email, hours, createdBy]);
  return token;
}

/** How many links of this kind were made for this customer in the last hour (to stop the button being used to spam). */
async function recent(customerId: string, kind: string): Promise<number> {
  return (await one<{ n: number }>(`select count(*)::int n from customer_tokens where customer_id = $1 and kind = $2 and created_at > now() - interval '1 hour'`, [customerId, kind]))?.n ?? 0;
}

async function sendLink(to: string, customerId: string, subject: string, heading: string, body: string, button: string, path: string) {
  // Transactional, so it goes even to people who turned off alert emails; sendAlertEmails adds the footer.
  return (await sendAlertEmails([{ to, customerId, subject, heading, body, button, path, promo: false, transactional: true }])).sent > 0;
}

export async function sendVerifyEmail(customerId: string): Promise<'sent' | 'no_email' | 'verified' | 'too_many' | 'not_configured' | 'failed'> {
  const c = await one<{ email: string | null; email_verified_at: Date | null; full_name: string }>('select email, email_verified_at, full_name from customers where id = $1', [customerId]);
  if (!c?.email) return 'no_email';
  if (c.email_verified_at) return 'verified';
  if (!emailConfigured()) return 'not_configured';
  if (await recent(customerId, 'verify_email') >= 3) return 'too_many';
  const token = await makeToken(customerId, 'verify_email', 72, c.email);
  const ok = await sendLink(c.email, customerId, 'Confirm your email for Cesspro Networks WiFi', `Hi ${c.full_name.split(' ')[0]}, confirm your email`,
    'Tap the button to confirm this is your email address. Then you can reset your password by email and get plan reminders.',
    'Confirm my email', `/verify-email?t=${token}`);
  return ok ? 'sent' : 'failed';
}

/** Marks the email verified if the token is good and the address has not changed since. Returns the customer id. */
export async function verifyEmailToken(token: string): Promise<string | null> {
  const row = await one<{ customer_id: string }>(
    `update customer_tokens t set used_at = now()
       from customers c
      where t.token_hash = $1 and t.kind = 'verify_email' and t.used_at is null and t.expires_at > now()
        and c.id = t.customer_id and lower(c.email) = lower(t.email)
      returning t.customer_id`, [sha(token)]);
  if (!row) return null;
  await q('update customers set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [row.customer_id]);
  return row.customer_id;
}

/**
 * Forgot password. Sends a 1-hour link to the account's email. Opening it also confirms the email.
 * Says nothing about whether the account exists.
 */
/** An account with admin access (on or off) never resets its password by email: its mailbox must not be a way into admin. */
const ADMIN_LINKED = 'exists (select 1 from admins a where a.customer_id = customers.id)';

export async function requestPasswordReset(customerId: string): Promise<void> {
  const c = await one<{ email: string | null; email_verified_at: Date | null; admin: boolean }>(
    `select email, email_verified_at, ${ADMIN_LINKED} admin from customers where id = $1`, [customerId]);
  if (!c?.email || c.admin || !emailConfigured()) return;
  if (await recent(customerId, 'reset_password') >= 3) return;
  const token = await makeToken(customerId, 'reset_password', 1, c.email);
  await sendLink(c.email, customerId, 'Reset your Cesspro Networks WiFi password', 'Reset your password',
    'Someone asked to reset the password for your Cesspro Networks WiFi account. If it was you, tap the button within 1 hour. If not, ignore this email and nothing changes.',
    'Choose a new password', `/reset-password?t=${token}`);
}

export async function resetTokenValid(token: string): Promise<boolean> {
  return Boolean(await one(`select 1 from customer_tokens t where token_hash = $1 and kind = 'reset_password' and used_at is null and expires_at > now()
    and (t.created_by is not null or not exists (select 1 from admins a where a.customer_id = t.customer_id))`, [sha(token)]));
}

/**
 * For a team member with admin access (who cannot reset by email): a Lord admin makes a 1-hour link
 * and passes it on privately. Earlier unused links for that account stop working.
 */
export async function makeTeamResetLink(customerId: string, lordAdminId: string): Promise<string> {
  await q(`update customer_tokens set used_at = now() where customer_id = $1 and kind = 'reset_password' and used_at is null`, [customerId]);
  return makeToken(customerId, 'reset_password', 1, null, lordAdminId);
}

/** Uses up the token and sets the new password. All other reset links stop working and older logins are signed out. */
export async function resetPassword(token: string, hash: string): Promise<string | null> {
  // A link sent before the account got admin access stops working once it has it.
  const row = await one<{ customer_id: string; email: string | null }>(
    `update customer_tokens t set used_at = now()
      where t.token_hash = $1 and t.kind = 'reset_password' and t.used_at is null and t.expires_at > now()
        and (t.created_by is not null or not exists (select 1 from admins a where a.customer_id = t.customer_id))
      returning t.customer_id, t.email`, [sha(token)]);
  if (!row) return null;
  await q(`update customers set password_hash = $2, password_changed_at = now(),
             email_verified_at = case when $3::text is not null and lower(email) = lower($3) then coalesce(email_verified_at, now()) else email_verified_at end
           where id = $1`, [row.customer_id, hash, row.email]);
  await q(`update customer_tokens set used_at = now() where customer_id = $1 and kind = 'reset_password' and used_at is null`, [row.customer_id]);
  return row.customer_id;
}
