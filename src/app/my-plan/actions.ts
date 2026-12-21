'use server';
import { redirect } from 'next/navigation';
import { requireCustomer } from '@/lib/auth';
import { q } from '@/lib/db';

export async function saveEmailPrefs(form: FormData) {
  const c = await requireCustomer('/my-plan');
  await q('update customers set email_alerts = $2, email_promos = $3 where id = $1',
    [c.id, form.get('email_alerts') === 'on', form.get('email_promos') === 'on']);
  redirect('/my-plan?emailsaved=1#email');
}
