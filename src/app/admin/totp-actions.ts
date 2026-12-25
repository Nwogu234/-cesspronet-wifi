'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { one, q, tx } from '@/lib/db';
import { clearStep, currentAdmin, readStep, signInAdmin } from '@/lib/auth';
import { recordAttempt, tooManyFails } from '@/lib/attempts';
import { str } from '@/lib/format';
import { siteUrl } from '@/lib/paystack';
import { SHOW_COOKIE } from '@/lib/totp-show';
import { matchStep, newRecoveryCodes, newSecret, recoveryHash, seal, totpConfigured, unseal } from '@/lib/totp';

// Two-step login. Design: docs/agent-and-2fa-design.md section 5.
// A wrong code counts in admin_login_attempts like a wrong password (5 in 15 minutes, then wait).

const attemptKeys = (id: string, customerId: string | null) => [`totp:${id}`, ...(customerId ? [`customer:${customerId}`] : [])];

/** Who is setting up: a Lord admin sent here after the password, or a signed-in admin turning it on by choice. */
async function setupWho(): Promise<{ id: string; customer_id: string | null; fromStep: boolean } | null> {
  const s = await readStep('setup');
  if (s && !s.totp_on) return { id: s.id, customer_id: s.customer_id, fromStep: true };
  const a = await currentAdmin();
  if (!a) return null;
  const r = await one<{ customer_id: string | null; totp_on: boolean }>('select customer_id, totp_enabled_at is not null totp_on from admins where id = $1', [a.id]);
  return r && !r.totp_on ? { id: a.id, customer_id: r.customer_id, fromStep: false } : null;
}

// security-reviewed: needs the password step (setup cookie) or a signed-in admin; never touches a login that has TOTP on.
export async function totpBegin() {
  if (!totpConfigured()) redirect('/admin/login/setup?e=off');
  const who = await setupWho();
  if (!who) redirect('/admin/login');
  const secret = newSecret();
  const codes = newRecoveryCodes();
  await tx(async (c) => {
    const r = await c.query(`update admins set totp_secret_enc = $2 where id = $1 and totp_enabled_at is null`, [who.id, seal(secret)]);
    if (r.rowCount !== 1) throw new Error('two-step login is already on');
    await c.query('delete from admin_recovery_codes where admin_id = $1', [who.id]);
    for (const code of codes) await c.query('insert into admin_recovery_codes (admin_id, code_hash) values ($1, $2)', [who.id, recoveryHash(code)]);
  });
  // Shown once: sealed in a short httpOnly cookie read only by the setup page, never in a URL.
  (await cookies()).set(SHOW_COOKIE, seal(JSON.stringify({ id: who.id, secret, codes })), {
    httpOnly: true, sameSite: 'strict', secure: siteUrl().startsWith('https://'), path: '/admin/login/setup', maxAge: 600,
  });
  redirect('/admin/login/setup');
}

// security-reviewed: turns TOTP on only after a live code AND one recovery code both check out.
export async function totpConfirm(form: FormData) {
  const who = await setupWho();
  if (!who) redirect('/admin/login');
  const keys = attemptKeys(who.id, who.customer_id);
  if (await tooManyFails(keys)) redirect('/admin/login/setup?e=wait');
  const row = await one<{ enc: string | null }>('select totp_secret_enc enc from admins where id = $1 and totp_enabled_at is null', [who.id]);
  const secret = row?.enc ? unseal(row.enc) : null;
  const step = secret ? matchStep(secret, str(form, 'code'), null) : null;
  const rh = recoveryHash(str(form, 'recovery'));
  let ok = false;
  if (secret && step !== null && rh) {
    ok = await tx(async (c) => {
      const used = await c.query(
        `update admin_recovery_codes set used_at = now() where admin_id = $1 and code_hash = $2 and used_at is null`, [who.id, rh]);
      if (used.rowCount !== 1) return false;
      const on = await c.query(
        `update admins set totp_enabled_at = now(), totp_last_step = $2, changed_at = now() where id = $1 and totp_enabled_at is null`, [who.id, step]);
      return on.rowCount === 1;
    });
  }
  await recordAttempt(keys, ok);
  if (!ok) redirect('/admin/login/setup?e=1');
  (await cookies()).delete({ name: SHOW_COOKIE, path: '/admin/login/setup' });
  await clearStep();
  // changed_at moved, so every older session of this login has ended; this new one has passed the second step.
  await signInAdmin(who.id, true);
  redirect('/admin?saved=' + encodeURIComponent('Two-step login is on. Keep your 9 other recovery codes somewhere safe.'));
}

// security-reviewed: the second step of the login; needs the password step cookie.
export async function totpVerify(form: FormData) {
  const s = await readStep('code');
  if (!s) redirect('/admin/login');
  const keys = attemptKeys(s.id, s.customer_id);
  if (await tooManyFails(keys)) redirect('/admin/login/two-step?e=wait');
  const typed = str(form, 'code');
  let ok = false;
  if (/^\s*\d{3}\s?\d{3}\s*$/.test(typed)) {
    const row = await one<{ enc: string; last: string | null }>(
      'select totp_secret_enc enc, totp_last_step last from admins where id = $1 and totp_enabled_at is not null', [s.id]);
    const secret = row ? unseal(row.enc) : null;
    const step = secret ? matchStep(secret, typed, row!.last === null ? null : Number(row!.last)) : null;
    // Each 30-second code works once, even if two logins race.
    if (step !== null) ok = (await q(
      `update admins set totp_last_step = $2 where id = $1 and (totp_last_step is null or totp_last_step < $2) returning id`, [s.id, step])).length === 1;
  } else {
    const rh = recoveryHash(typed);
    if (rh) ok = (await q(
      `update admin_recovery_codes set used_at = now() where admin_id = $1 and code_hash = $2 and used_at is null returning id`, [s.id, rh])).length === 1;
  }
  await recordAttempt(keys, ok);
  if (!ok) redirect('/admin/login/two-step?e=1');
  await clearStep();
  await signInAdmin(s.id, true);
  redirect('/admin');
}
