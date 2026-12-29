'use server';
import { redirect } from 'next/navigation';
import { requireCustomer } from '@/lib/auth';
import { q } from '@/lib/db';
import { str } from '@/lib/format';
import { ambassadorFor, join } from '@/lib/ambassadors';
import { claimTask, isTaskKey, TASKS, type TaskKey } from '@/lib/tasks';

/** Become a Cesspro Ambassador: gets a personal code and share link straight away. */
export async function joinAmbassadors(form: FormData) {
  const c = await requireCustomer('/earn');
  if (form.get('agree') !== 'on') redirect('/earn?e=' + encodeURIComponent('Please tick that you agree to the rules first.') + '#join');
  await join(c.id, c.full_name);
  redirect('/earn?joined=1#mine');
}

/** Where commission is paid. Staff check the account name matches before the first transfer. */
export async function saveBank(form: FormData) {
  const c = await requireCustomer('/earn');
  const a = await ambassadorFor(c.id);
  if (!a) redirect('/earn');
  const bank = str(form, 'bank_name').slice(0, 80);
  const number = str(form, 'account_number').replace(/\D/g, '');
  const name = str(form, 'account_name').slice(0, 120);
  const fail = (m: string) => redirect('/earn?e=' + encodeURIComponent(m) + '#bank');
  if (!bank || !name) fail('Enter the bank and the name on the account.');
  if (!/^\d{10}$/.test(number)) fail('A Nigerian account number has 10 digits.');
  await q(`update ambassadors set bank_name = $2, account_number = $3, account_name = $4, updated_at = now(),
                  bank_changed_at = case when (bank_name, account_number, account_name) is distinct from ($2, $3, $4) then now() else bank_changed_at end
            where id = $1`, [a.id, bank, number, name]);
  redirect('/earn?bank=1#bank');
}

/** Collect the points for an "Earn more CessPoints" task. Checked again on the server: see claimTask. */
export async function claimTaskAction(form: FormData) {
  const c = await requireCustomer('/earn');
  const key = str(form, 'task');
  const back = (m: string) => redirect('/earn?pts=' + encodeURIComponent(m) + '#tasks');
  if (!isTaskKey(key)) back('That task was not found.');
  const r = await claimTask(c.id, key as TaskKey, { standalone: form.get('standalone') === '1' });
  const t = TASKS.find((x) => x.key === key)!;
  back(r === 'ok' ? `+${t.points} CessPoints added.` : r === 'done' ? 'You already got these points.'
    : r === 'locked' ? 'Tasks unlock after your first plan.'
    : key === 'email' ? 'Confirm your email first: open the link we sent you, or add it on Profile.'
    : key === 'streak' ? 'Not 4 weeks yet. Keep a plan running and try again.'
    : key === 'alerts' ? 'Alerts are not reaching this phone yet. Turn them on on My WiFi, then try again.'
    : 'Open Cesspro WiFi from your home screen, then tap again.');
}
