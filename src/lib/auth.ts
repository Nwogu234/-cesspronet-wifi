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
const readCookie = async (name: string, aud: string) => (await readToken(name, aud))?.sub ?? null;

export type Customer = { id: string; full_name: string; phone: string | null; email: string | null };
export type Admin = { id: string; full_name: string; email: string; role: 'owner' | 'admin' };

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
  const id = await readCookie(ADMIN_COOKIE, 'admin');
  if (!id) return null;
  return one<Admin>('select id, full_name, email, role from admins where id = $1 and active', [id]);
}

export async function requireAdmin(): Promise<Admin> {
  const a = await currentAdmin();
  if (!a) redirect('/admin/login');
  return a;
}

export async function requireOwner(): Promise<Admin> {
  const a = await requireAdmin();
  if (a.role !== 'owner') redirect('/admin');
  return a;
}

/** Only allow redirects back into our own site. */
export function safeNext(next: string | undefined | null, fallback = '/wifi'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback;
  return next;
}
