'use server';
import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { one, q } from '@/lib/db';
import { currentCustomer, safeNext, signInCustomer } from '@/lib/auth';
import { normalisePhone, str } from '@/lib/format';
import { beginCheckout, orderByReference, settle } from '@/lib/orders';
import { paymentMode } from '@/lib/paystack';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export async function buy(form: FormData) {
  const planId = str(form, 'plan');
  const slug = str(form, 'slug').replace(/[^a-z0-9-]/g, '');
  const back = `/l/${slug}`;
  const customer = await currentCustomer();
  // Most buyers are new, so ask them to create an account first. The page links to Log in for returning buyers.
  if (!customer) redirect(`/register?next=${encodeURIComponent(back)}`);
  if (!/^[0-9a-f-]{36}$/.test(planId)) redirect(`${back}?e=no_plan`);
  const r = await beginCheckout(customer, planId);
  if (!r.ok) redirect(`${back}?e=${r.reason}`);
  redirect(r.url);
}

export async function register(form: FormData) {
  const next = safeNext(str(form, 'next'));
  const name = str(form, 'name');
  const phone = normalisePhone(str(form, 'phone'));
  const email = str(form, 'email').toLowerCase() || null;
  const password = String(form.get('password') ?? '');
  const fail = (m: string) => redirect(`/register?e=${encodeURIComponent(m)}&next=${encodeURIComponent(next)}`);
  if (name.length < 2 || name.length > 80) fail('Please enter your name.');
  if (!phone) fail('Please enter a valid phone number, for example 08012345678.');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('That email address does not look right.');
  if (password.length < 6 || password.length > 100) fail('Password must be at least 6 characters.');
  if (form.get('consent') !== 'on') fail('Please tick the box to agree to the privacy notice.');
  const hash = await bcrypt.hash(password, 10);
  if (email && await one('select 1 from customers where lower(email) = $1', [email])) {
    fail('That email address already has an account. Please log in instead.');
  }
  let row: { id: string } | null = null;
  try {
    row = await one<{ id: string }>(
      `insert into customers (full_name, phone, email, password_hash, consent_at) values ($1,$2,$3,$4, now())
       on conflict (phone) do nothing returning id`, [name, phone, email, hash]);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') fail('That email address already has an account. Please log in instead.');
    throw e;
  }
  if (!row) fail('That phone number already has an account. Please log in instead.');
  await signInCustomer(row!.id);
  redirect(next);
}

export async function login(form: FormData) {
  const next = safeNext(str(form, 'next'));
  const who = str(form, 'who');
  const password = String(form.get('password') ?? '');
  // Anything with an @ is an email address, everything else is treated as a phone number.
  const phone = who.includes('@') ? null : normalisePhone(who);
  const row = who.includes('@')
    ? await one<{ id: string; password_hash: string }>('select id, password_hash from customers where lower(email) = lower($1)', [who])
    : phone ? await one<{ id: string; password_hash: string }>('select id, password_hash from customers where phone = $1', [phone]) : null;
  // compare even when the account is missing, so the response time does not reveal which phones have accounts
  const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) redirect(`/login?e=1&next=${encodeURIComponent(next)}`);
  await signInCustomer(row.id);
  redirect(next);
}

/** Pretend payment, only when PAYMENT_MODE is not "paystack". */
export async function fakePay(form: FormData) {
  if (paymentMode() !== 'fake') redirect('/wifi');
  const reference = str(form, 'reference');
  const customer = await currentCustomer();
  const order = await orderByReference(reference);
  if (!customer || !order || order.customer_id !== customer.id) redirect('/wifi');
  if (str(form, 'result') === 'cancel') {
    await q('select release_hold($1)', [order.id]);
    redirect('/wifi');
  }
  await settle(reference, { fakePaid: true });
  redirect(`/pay/callback?reference=${encodeURIComponent(reference)}`);
}
