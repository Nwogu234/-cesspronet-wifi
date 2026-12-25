import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignJWT, jwtVerify } from 'jose';
import { one } from './db';
import { siteUrl } from './paystack';

const CUSTOMER_COOKIE = 'cw_customer';
const ADMIN_COOKIE = 'cw_admin';

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be set to at least 32 characters');
  return new TextEncoder().encode(s);
}

async function setCookie(name: string, sub: string, aud: string, days: number) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(`${days}d`)
    .sign(secret());
  (await cookies()).set(name, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: siteUrl().startsWith('https://'),
    path: '/',
    maxAge: days * 86400,
  });
}

async function readToken(name: string, aud: string): Promise<{ sub: string; iat: number } | null> {
  const token = (await cookies()).get(name)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { audience: aud });
    return payload.sub ? { sub: payload.sub, iat: payload.iat ?? 0 } : null;
  } catch {
    return null;
  }
}

export type Customer = { id: string; full_name: string; phone: string | null; email: string | null };
/** role 'owner' is shown as "Lord admin": can do everything, and is the only role that can manage the team. */
export type Admin = { id: string; full_name: string; email: string; role: 'owner' | 'admin' };
export const isLordAdmin = (a: Pick<Admin, 'role'> | null | undefined) => a?.role === 'owner';
export const roleLabel = (role: string) => (role === 'owner' ? 'Lord admin' : 'Admin');

export const signInCustomer = (id: string) => setCookie(CUSTOMER_COOKIE, id, 'customer', 60);
export const signInAdmin = (id: string) => setCookie(ADMIN_COOKIE, id, 'admin', 1);
export async function signOutCustomer() { (await cookies()).delete(CUSTOMER_COOKIE); }
export async function signOutAdmin() { (await cookies()).delete(ADMIN_COOKIE); }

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

export async function currentAdmin(): Promise<Admin | null> {
  const t = await readToken(ADMIN_COOKIE, 'admin');
  if (!t) return null;
  // A login linked to a customer account uses that account's name and email, and its password:
  // changing that password signs out admin logins made before it too.
  return one<Admin>(
    `select a.id, coalesce(c.full_name, a.full_name) full_name, coalesce(c.email, a.email) email, a.role
       from admins a left join customers c on c.id = a.customer_id
      where a.id = $1 and a.active and a.role <> 'agent'
        and (a.changed_at is null or floor(extract(epoch from a.changed_at)) <= $2)
        and (c.id is null or c.password_changed_at is null or floor(extract(epoch from c.password_changed_at)) <= $2)`, [t.sub, t.iat]);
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
