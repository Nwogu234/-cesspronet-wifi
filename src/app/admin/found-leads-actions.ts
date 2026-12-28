'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { one, q, tx } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { normalisePhone, str } from '@/lib/format';
import { logActivity } from '@/lib/activity';
import { FOUND_TO_SERVICE, type FoundService } from '@/lib/found-leads';

// Leads > Found online. Steps: to_check -> ok (only someone allowed to OK leads) -> replied -> talking (becomes a
// normal lead) or no_answer; not_fit closes it at any step before talking. The site never sends anything itself.

const UUID = /^[0-9a-f-]{36}$/;
const back = (m: string, ok = false, status = '') =>
  redirect(`/admin/found-leads?${ok ? 'saved' : 'e'}=${encodeURIComponent(m)}${status ? `&status=${status}` : ''}`);
const done = (m: string, status: string) => { revalidatePath('/admin/found-leads'); back(m, true, status); };

async function lead(form: FormData) {
  const id = str(form, 'id');
  if (!UUID.test(id)) back('That lead was not found.');
  return { id, filter: /^[a-z_]{0,12}$/.test(str(form, 'filter')) ? str(form, 'filter') : '' };
}

/** Marks a found lead "OK to reply". Only a team member switched on for it on the Team page. */
export async function okFoundLead(form: FormData) {
  const admin = await requireAdmin();
  const { id, filter } = await lead(form);
  const may = await one<{ ok: boolean }>('select approves_found_leads ok from admins where id = $1 and active', [admin.id]);
  if (!may?.ok) back('Only a team member allowed to OK found leads can do this. A Lord admin sets it on the Team page.', false, filter);
  const r = await one<{ who: string }>(
    `update found_leads set status = 'ok', ok_by = $2, ok_at = now(), updated_at = now()
      where id = $1 and status = 'to_check' returning who`, [id, admin.id]);
  if (!r) back('That lead is not waiting to be checked.', false, filter);
  await logActivity(admin.id, 'lead', 'OKed a found lead for a reply');
  done('OK to reply. Open the post, copy the reply and send it from your own account.', filter);
}

/** Someone sent the reply from their own account. */
export async function repliedFoundLead(form: FormData) {
  const admin = await requireAdmin();
  const { id, filter } = await lead(form);
  const r = await one(`update found_leads set status = 'replied', replied_by = $2, replied_at = now(), updated_at = now()
                        where id = $1 and status = 'ok' returning id`, [id, admin.id]);
  if (!r) back('Only a lead marked OK can be marked replied.', false, filter);
  await logActivity(admin.id, 'lead', 'Replied to a found lead');
  done('Marked replied.', filter);
}

/** Closes a lead: not_fit (any step before talking) or no_answer (after a reply). */
export async function closeFoundLead(form: FormData) {
  const admin = await requireAdmin();
  const { id, filter } = await lead(form);
  const how = str(form, 'how') === 'no_answer' ? 'no_answer' : 'not_fit';
  const from = how === 'no_answer' ? ['replied'] : ['to_check', 'ok', 'replied'];
  const r = await one(`update found_leads set status = $2, closed_at = now(), updated_at = now()
                        where id = $1 and status = any($3::text[]) returning id`, [id, how, from]);
  if (!r) back('That lead cannot be closed that way now.', false, filter);
  await logActivity(admin.id, 'lead', how === 'no_answer' ? 'Closed a found lead: no answer' : 'Closed a found lead: not a fit');
  done('Closed. It is deleted after 90 days.', filter);
}

/** They answered: make it a normal lead (quote, job) with the phone number they gave. */
export async function talkingFoundLead(form: FormData) {
  const admin = await requireAdmin();
  const { id, filter } = await lead(form);
  const phone = normalisePhone(str(form, 'phone'));
  if (!phone) back('Type the phone number they gave you.', false, filter);
  const made = await tx(async (c) => {
    const f = (await c.query<{ who: string; town: string | null; state: string | null; service: FoundService; need: string }>(
      `select who, town, state, service, need from found_leads where id = $1 and status = 'replied' for update`, [id])).rows[0];
    if (!f) return null;
    const place = [f.town, f.state].filter(Boolean).join(', ') || null;
    const l = (await c.query<{ id: string }>(
      `insert into service_leads (source, name, phone, location, services, message, updated_by)
       values ('found', $1, $2, $3, $4, $5, $6) returning id`,
      [f.who, phone, place, [FOUND_TO_SERVICE[f.service]], `Found online. They posted: ${f.need}`.slice(0, 4000), admin.id])).rows[0];
    await c.query(`update found_leads set status = 'talking', lead_id = $2, updated_at = now() where id = $1`, [id, l.id]);
    return l.id;
  });
  if (!made) back('Only a lead you replied to can move on.', false, filter);
  await logActivity(admin.id, 'lead', 'A found lead answered: made a normal lead');
  revalidatePath('/admin/leads');
  redirect('/admin/leads?saved=1');
}

/** Notes, and the small/big job mark (big jobs stay with Paschal; used by the student board later). */
export async function saveFoundLead(form: FormData) {
  await requireAdmin();
  const { id, filter } = await lead(form);
  const size = ['small', 'big'].includes(str(form, 'job_size')) ? str(form, 'job_size') : null;
  await q(`update found_leads set notes = $2, job_size = $3, updated_at = now() where id = $1`,
    [id, str(form, 'notes').slice(0, 2000) || null, size]);
  done('Saved.', filter);
}
