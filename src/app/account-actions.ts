'use server';
import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { requireCustomer, signInCustomer } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { normalisePhone, str } from '@/lib/format';
import { requestPasswordReset, resetPassword, sendVerifyEmail } from '@/lib/account';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function forgotPassword(form: FormData) {
  const who = str(form, 'who');
  const phone = who.includes('@') ? null : normalisePhone(who);
  const c = who.includes('@')
    ? await one<{ id: string }>('select id from customers where lower(email) = lower($1)', [who])
    : phone ? await one<{ id: string }>('select id from customers where phone = $1', [phone]) : null;
  if (c) await requestPasswordReset(c.id).catch((e) => console.warn('[reset] send failed', String(e)));
  redirect('/forgot?sent=1');
}

export async function chooseNewPassword(form: FormData) {
  const token = str(form, 't');
  const password = String(form.get('password') ?? '');
  const back = (m: string) => redirect(`/reset-password?t=${encodeURIComponent(token)}&e=${encodeURIComponent(m)}`);
  if (password.length < 6 || password.length > 100) back('Password must be at least 6 characters.');
  if (password !== String(form.get('password2') ?? '')) back('The two passwords are not the same.');
  const id = await resetPassword(token, await bcrypt.hash(password, 10));
  if (!id) redirect('/reset-password?t=&e=' + encodeURIComponent('This link has expired or was already used.'));
  await signInCustomer(id);
  redirect('/my-plan?reset=1');
}

/** Add or change the email on the account. It must be confirmed again before it is used. */
export async function setEmail(form: FormData) {
  const c = await requireCustomer('/my-plan');
  const email = str(form, 'email').toLowerCase();
  const back = (m: string) => redirect(`/my-plan?email=${encodeURIComponent(m)}#email`);
  // The email of an account with admin access is also its admin login, so a stray logged-in phone must not change it.
  if (await one('select 1 from admins where customer_id = $1 and active', [c.id])) {
    back('This account has admin access, so its email can only be changed by a Lord admin. Ask them.');
  }
  if (!EMAIL.test(email) || email.length > 200) back('That email address does not look right.');
  if (email === (c.email ?? '').toLowerCase()) back('That is already your email.');
  if (await one('select 1 from customers where lower(email) = $1 and id <> $2', [email, c.id])) back('That email address is used by another account.');
  try {
    await q('update customers set email = $2, email_verified_at = null where id = $1', [c.id, email]);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') back('That email address is used by another account.');
    throw e;
  }
  const r = await sendVerifyEmail(c.id);
  back(r === 'sent' ? `We sent a link to ${email}. Open it to confirm.` : 'Saved. We could not send the confirmation email right now, please try again later.');
}

export async function resendVerify() {
  const c = await requireCustomer('/my-plan');
  const r = await sendVerifyEmail(c.id);
  const m = { sent: `We sent a new link to ${c.email}.`, too_many: 'We already sent a few links. Please check your inbox and spam folder, or try again in an hour.',
    verified: 'Your email is already confirmed.', no_email: 'Add an email first.', not_configured: 'Email is not available right now.', failed: 'Sending failed. Please try again later.' }[r];
  redirect(`/my-plan?email=${encodeURIComponent(m)}#email`);
}

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

/** Change password while logged in. Needs the current password. Other logins (and admin logins on this account) are signed out. */
export async function changePassword(form: FormData) {
  const c = await requireCustomer('/my-plan');
  const back = (m: string) => redirect(`/my-plan?pw=${encodeURIComponent(m)}#password`);
  const password = String(form.get('password') ?? '');
  if (password.length < 6 || password.length > 100) back('New password must be at least 6 characters.');
  if (password !== String(form.get('password2') ?? '')) back('The two new passwords are not the same.');
  const row = await one<{ password_hash: string }>('select password_hash from customers where id = $1', [c.id]);
  if (!(await bcrypt.compare(String(form.get('current') ?? ''), row?.password_hash ?? DUMMY_HASH))) back('Your current password is not right.');
  await q('update customers set password_hash = $2, password_changed_at = now() where id = $1', [c.id, await bcrypt.hash(password, 10)]);
  await q(`update customer_tokens set used_at = now() where customer_id = $1 and kind = 'reset_password' and used_at is null`, [c.id]);
  await signInCustomer(c.id);
  back('Saved. Other phones were logged out.');
}
