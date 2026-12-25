import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignJWT, jwtVerify } from 'jose';
import { one, q } from './db';
import { alertLordAdmins } from './notify';
import { totpConfigured } from './totp';
import { siteUrl } from './paystack';

const CUSTOMER_COOKIE = 'cw_customer';
const ADMIN_COOKIE = 'cw_admin';
const STEP_COOKIE = 'cw_admin_step';

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be set to at least 32 characters');
  return new TextEncoder().encode(s);
}

async function setCookie(name: string, sub: string, aud: string, seconds: number, claims: Record<string, string | boolean> = {}) {
  const token = await new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(`${seconds}s`)
    .sign(secret());
  (await cookies()).set(name, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: siteUrl().startsWith('https://'),
    path: '/',
    maxAge: seconds,
  });
}

type Token = { sub: string; iat: number; mfa: boolean; p: string | null };
async function readToken(name: string, aud: string): Promise<Token | null> {
  const token = (await cookies()).get(name)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { audience: aud });
    return payload.sub
      ? { sub: payload.sub, iat: payload.iat ?? 0, mfa: payload.mfa === true, p: typeof payload.p === 'string' ? payload.p : null }
      : null;
  } catch {
    return null;
  }
}

export type Customer = { id: string; full_name: string; phone: string | null; email: string | null };
/** role 'owner' is shown as "Lord admin": can do everything, and is the only role that can manage the team. */
export type Admin = { id: string; full_name: string; email: string; role: 'owner' | 'admin' };
export const isLordAdmin = (a: Pick<Admin, 'role'> | null | undefined) => a?.role === 'owner';
export const roleLabel = (role: string) => (role === 'owner' ? 'Lord admin' : 'Admin');

export const signInCustomer = (id: string) => setCookie(CUSTOMER_COOKIE, id, 'customer', 60 * 86400);
/** mfa: the second step (TOTP or a recovery code) was passed for this session. */
export const signInAdmin = (id: string, mfa: boolean) => setCookie(ADMIN_COOKIE, id, 'admin', 86400, { mfa });
export async function signOutCustomer() { (await cookies()).delete(CUSTOMER_COOKIE); }
export async function signOutAdmin() { (await cookies()).delete(ADMIN_COOKIE); (await cookies()).delete(STEP_COOKIE); }

export async function currentCustomer(): Promise<Customer | null> {
  const t = await readToken(CUSTOMER_COOKIE, 'customer');
  if (!t) return null;
  // A password change signs out every login made before it.
  return one<Customer>(
    `select id, full_name, phone, email from customers
      where id = $1 and (password_changed_at is null or floor(extract(epoch from password_changed_at)) <= $2)`, [t.sub, t.iat]);
}

export async function requireCustomer(next: string): Promise<Customer> {
  const c = await currentCustomer();
  if (!c) redirect(`/login?next=${encodeURIComponent(next)}`);
  return c;
}

// The checks every admin cookie must pass: login active, not an agent, and made after the last change to the
// login (role, access, TOTP) and after the last password change of a linked customer account.
const LOGIN_STILL_VALID = `a.id = $1 and a.active and a.role <> 'agent'
        and (a.changed_at is null or floor(extract(epoch from a.changed_at)) <= $2)
        and (c.id is null or c.password_changed_at is null or floor(extract(epoch from c.password_changed_at)) <= $2)`;

export async function currentAdmin(): Promise<Admin | null> {
  const t = await readToken(ADMIN_COOKIE, 'admin');
  if (!t) return null;
  // A login linked to a customer account uses that account's name and email, and its password:
  // changing that password signs out admin logins made before it too.
  // Two-step login: a session counts only if it passed the second step whenever the login has TOTP on.
  // A Lord admin with no TOTP has no session at all once TOTP_KEY is set (they are sent to set it up).
  return one<Admin>(
    `select a.id, coalesce(c.full_name, a.full_name) full_name, coalesce(c.email, a.email) email, a.role
       from admins a left join customers c on c.id = a.customer_id
      where ${LOGIN_STILL_VALID}
        and (($3::boolean and a.totp_enabled_at is not null)
          or (not $3::boolean and a.totp_enabled_at is null and (a.role <> 'owner' or not $4::boolean)))`,
    [t.sub, t.iat, t.mfa, totpConfigured()]);
}

// ---------------------------------------------------------------- two-step login
// Between the password and the full session there is a short "step" cookie: purpose 'code' (type a TOTP or
// recovery code) or 'setup' (a Lord admin who must turn TOTP on first). It lasts 10 minutes and gives no access
// to /admin by itself.
export type StepPurpose = 'code' | 'setup';
export type StepAdmin = { id: string; email: string; role: string; customer_id: string | null; totp_on: boolean; purpose: StepPurpose };

async function setStep(id: string, purpose: StepPurpose) { await setCookie(STEP_COOKIE, id, 'admin-step', 600, { p: purpose }); }
export async function clearStep() { (await cookies()).delete(STEP_COOKIE); }

export async function readStep(want: StepPurpose): Promise<StepAdmin | null> {
  const t = await readToken(STEP_COOKIE, 'admin-step');
  if (!t || t.p !== want) return null;
  const a = await one<Omit<StepAdmin, 'purpose'>>(
    `select a.id, coalesce(c.email, a.email) email, a.role, a.customer_id, a.totp_enabled_at is not null totp_on
       from admins a left join customers c on c.id = a.customer_id
      where ${LOGIN_STILL_VALID}`, [t.sub, t.iat]);
  return a ? { ...a, purpose: want } : null;
}

/**
 * The one place a correct password turns into an admin session, for both login paths.
 * TOTP on: ask for the code. Lord admin without TOTP (and TOTP_KEY set): set it up first. Otherwise: signed in.
 */
export async function startAdminSession(id: string): Promise<never> {
  await envTotpReset(id);
  const a = await one<{ role: string; totp_on: boolean }>(
    `select role, totp_enabled_at is not null totp_on from admins where id = $1 and active and role <> 'agent'`, [id]);
  if (!a) redirect('/admin/login?e=1');
  if (a.totp_on) { await setStep(id, 'code'); redirect('/admin/login/two-step'); }
  if (a.role === 'owner' && totpConfigured()) { await setStep(id, 'setup'); redirect('/admin/login/setup'); }
  await signInAdmin(id, false);
  redirect('/admin');
}

/**
 * Last-resort reset when no other Lord admin can do it: env TOTP_RESET_EMAIL=<that admin's email>, then redeploy.
 * Runs only after the password was right, clears that one admin, and only once per deployment
 * (the deployment id is recorded), so leaving the variable set does not reset again on later logins.
 */
async function envTotpReset(id: string) {
  const want = process.env.TOTP_RESET_EMAIL?.trim().toLowerCase();
  const deploy = process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA;
  if (!want || !deploy) return;
  const done = await one<{ email: string }>(
    `with who as (select a.id, coalesce(c.email, a.email) email from admins a left join customers c on c.id = a.customer_id where a.id = $1)
     update admins a set totp_secret_enc = null, totp_enabled_at = null, totp_last_step = null,
            totp_reset_at = now(), totp_reset_by = null, totp_env_reset_deploy = $3, changed_at = now()
       from who
      where a.id = who.id and lower(who.email) = $2
        and a.totp_enabled_at is not null and a.totp_env_reset_deploy is distinct from $3
      returning who.email`, [id, want, deploy]);
  if (!done) return;
  await q('delete from admin_recovery_codes where admin_id = $1', [id]);
  console.warn(`[security] two-step login reset by TOTP_RESET_EMAIL for admin ${id}`);
  await alertLordAdmins('Two-step login was reset',
    `Two-step login for ${done.email} was reset with the TOTP_RESET_EMAIL setting. Remove TOTP_RESET_EMAIL from Vercel now. If nobody on the team asked for this, change that person's password at once.`, id);
}

export async function requireAdmin(): Promise<Admin> {
  const a = await currentAdmin();
  if (!a) redirect('/admin/login');
  return a;
}

/** Lord admin only. */
export async function requireOwner(): Promise<Admin> {
  const a = await requireAdmin();
  if (!isLordAdmin(a)) redirect('/admin');
  return a;
}
export const requireLordAdmin = requireOwner;

/** Only allow redirects back into our own site. */
export function safeNext(next: string | undefined | null, fallback = '/wifi'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback;
  return next;
}
