'use server';
import bcrypt from 'bcryptjs';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { one, q } from '@/lib/db';
import { currentCustomer, safeNext, signInCustomer } from '@/lib/auth';
import { normalisePhone, str } from '@/lib/format';
import { beginCheckout, orderByReference, settle } from '@/lib/orders';
import { payVia } from '@/lib/paystack';
import { testMode } from '@/lib/mode';
import { sendVerifyEmail } from '@/lib/account';
import { recordAttempt, tooManyFails } from '@/lib/attempts';
import { chooseMainLodge, chosenLodge } from '@/lib/lodge-choice';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const UUID = /^[0-9a-f-]{36}$/;

/** Start paying for a plan. Never depends on a second request carrying the login cookie, because some
 *  hotspot sign-in browsers drop cookies: a buyer with no session signs up or logs in and goes straight on to pay. */
export async function buy(form: FormData) {
  const planId = str(form, 'plan');
  const slug = str(form, 'slug').replace(/[^a-z0-9-]/g, '');
  const back = `/l/${slug}`;
  if (!UUID.test(planId)) redirect(`${back}?e=no_plan`);
  const customer = await currentCustomer();
  if (!customer) {
    const h = await headers();
    console.warn('[buy] no customer session', { hasCookies: Boolean(h.get('cookie')), ua: (h.get('user-agent') ?? '').slice(0, 160) });
    // Most buyers are new, so ask them to create an account first. The page links to Log in for returning buyers.
    redirect(`/register?next=${encodeURIComponent(back)}&plan=${planId}`);
  }
  // Free days: CessPoints are only ever spent together with a plan being bought (0 to 3, checked again on the server).
  const freeDays = Math.max(0, Math.min(3, Math.floor(Number(str(form, 'free_days')) || 0)));
  await checkoutAndGo(customer, planId, back, freeDays);
}

async function checkoutAndGo(customer: { id: string; phone: string | null; email: string | null }, planId: string, back: string, freeDays = 0): Promise<never> {
  // A buyer with no main lodge yet gets the lodge they buy at (it locks after the first real purchase).
  await q('update customers set main_lodge_id = (select lodge_id from plans where id = $2) where id = $1 and main_lodge_id is null', [customer.id, planId]);
  const r = await beginCheckout(customer, planId, await testMode(), freeDays);
  if (!r.ok) redirect(`${back}?e=${r.reason}`);
  redirect(r.url);
}

/** After sign-up or log-in: carry on to payment when a plan was chosen, otherwise go back where they came from. */
async function afterSignIn(customerId: string, form: FormData, next: string): Promise<never> {
  await signInCustomer(customerId);
  // The lodge picked before logging in becomes the main lodge, unless it is already locked by a purchase.
  const picked = await chosenLodge();
  if (picked) await chooseMainLodge(customerId, picked.id);
  const planId = str(form, 'plan');
  if (UUID.test(planId)) {
    const c = await one<{ id: string; phone: string | null; email: string | null }>('select id, phone, email from customers where id = $1', [customerId]);
    if (c) await checkoutAndGo(c, planId, next);
  }
  redirect(next);
}

export async function register(form: FormData) {
  const next = safeNext(str(form, 'next'));
  const name = str(form, 'name');
  const phoneRaw = str(form, 'phone');
  const phone = phoneRaw ? normalisePhone(phoneRaw) : null;
  const email = str(form, 'email').toLowerCase();
  const password = String(form.get('password') ?? '');
  const plan = UUID.test(str(form, 'plan')) ? `&plan=${str(form, 'plan')}` : '';
  const fail = (m: string) => redirect(`/register?e=${encodeURIComponent(m)}&next=${encodeURIComponent(next)}${plan}`);
  if (name.length < 2 || name.length > 80) fail('Please enter your name.');
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) fail('Please enter a valid email address.');
  if (phoneRaw && !phone) fail('That phone number does not look right, for example 08012345678. You can also leave it empty.');
  if (password.length < 6 || password.length > 100) fail('Password must be at least 6 characters.');
  if (form.get('consent') !== 'on') fail('Please tick the box to agree to the privacy notice.');
  const hash = await bcrypt.hash(password, 10);
  if (await one('select 1 from customers where lower(email) = $1', [email])) {
    fail('That email address already has an account. Please log in instead.');
  }
  if (phone && await one('select 1 from customers where phone = $1', [phone])) fail('That phone number already has an account. Please log in instead.');
  let row: { id: string } | null = null;
  try {
    row = await one<{ id: string }>(
      `insert into customers (full_name, phone, email, password_hash, consent_at) values ($1,$2,$3,$4, now())
       returning id`, [name, phone, email, hash]);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') fail('That email address or phone number already has an account. Please log in instead.');
    throw e;
  }
  if (!row) fail('Something went wrong. Please try again.');
  await sendVerifyEmail(row!.id).catch((e) => console.warn('[verify] send failed', String(e)));
  await afterSignIn(row!.id, form, next);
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
  const plan = UUID.test(str(form, 'plan')) ? `&plan=${str(form, 'plan')}` : '';
  // One wrong-password counter per account, shared with the admin login; unknown accounts count by what was typed.
  const keys = [row ? `customer:${row.id}` : (phone ?? who.toLowerCase()).slice(0, 200)];
  if (await tooManyFails(keys)) redirect(`/login?e=wait&next=${encodeURIComponent(next)}${plan}`);
  const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  await recordAttempt(keys, Boolean(row && ok));
  if (!row || !ok) redirect(`/login?e=1&next=${encodeURIComponent(next)}${plan}`);
  await afterSignIn(row.id, form, next);
}

/** Pretend payment, only when PAYMENT_MODE is not "paystack". */
export async function fakePay(form: FormData) {
  const reference = str(form, 'reference');
  const customer = await currentCustomer();
  const order = await orderByReference(reference);
  if (!order || payVia(order.is_test) !== 'fake') redirect('/wifi');
  // A test order can only be pretend-paid by staff who are in test mode, not by anyone who knows the reference.
  if (order.is_test && !(await testMode())) redirect('/wifi');
  if (!order || (customer ? order.customer_id !== customer.id : Date.now() - new Date(order.created_at).getTime() > 3600_000)) redirect('/wifi');
  if (str(form, 'result') === 'cancel') {
    await q('select release_hold($1)', [order.id]);
    await q('select release_hold(id) from orders where free_with = $1', [order.id]);
    redirect('/wifi');
  }
  await settle(reference, { fakePaid: true });
  redirect(`/pay/callback?reference=${encodeURIComponent(reference)}`);
}
