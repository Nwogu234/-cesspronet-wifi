'use server';
import { redirect } from 'next/navigation';
import { requireCustomer } from '@/lib/auth';
import { q } from '@/lib/db';
import { str } from '@/lib/format';
import { testMode } from '@/lib/mode';
import { redeem } from '@/lib/points';

export async function saveEmailPrefs(form: FormData) {
  const c = await requireCustomer('/profile');
  await q('update customers set email_alerts = $2, email_promos = $3 where id = $1',
    [c.id, form.get('email_alerts') === 'on', form.get('email_promos') === 'on']);
  redirect('/profile?emailsaved=1#email');
}

/** Swap CessPoints for a free plan. The code is shown on the same page a paid plan uses. */
export async function redeemPoints(form: FormData) {
  const c = await requireCustomer('/earn');
  const plan = str(form, 'plan_id');
  if (!/^[0-9a-f-]{36}$/.test(plan)) redirect('/earn');
  const r = await redeem(c.id, plan, await testMode());
  if (r.ok) redirect(`/pay/callback?reference=${encodeURIComponent(r.reference)}`);
  const why = { no_plan: 'That reward is not offered any more.', not_enough: 'You do not have enough points for that yet.', sold_out: 'That lodge has no codes left for this plan right now. Try again later, or pick another lodge.', no_router: 'That lodge is not connected yet. Pick another lodge.' }[r.reason];
  redirect('/earn?pts=' + encodeURIComponent(why));
}
