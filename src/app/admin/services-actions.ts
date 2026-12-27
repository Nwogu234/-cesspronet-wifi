'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { one, q } from '@/lib/db';
import { requireAdmin, requireOwner } from '@/lib/auth';
import { normalisePhone, str } from '@/lib/format';
import { JOB_STATUSES, LEAD_STATUSES, SERVICE_OPTIONS } from '@/lib/services';
import { ambassadorForStaff, syncCommission } from '@/lib/ambassadors';

const UUID = /^[0-9a-f-]{36}$/;
const opt = (form: FormData, k: string, max: number) => str(form, k).slice(0, max) || null;
const date = (form: FormData, k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(str(form, k)) ? str(form, k) : null);
const kobo = (form: FormData, k: string) => {
  const v = str(form, k).replace(/[,\s₦]/g, '');
  if (!v) return null;
  const n = Math.round(Number(v) * 100);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const services = (form: FormData) => form.getAll('services').map(String).filter((s) => (SERVICE_OPTIONS as readonly string[]).includes(s));

// ------------------------------------------------------------------ leads

export async function addLead(form: FormData) {
  const admin = await requireAdmin();
  const fail = (m: string) => redirect('/admin/leads?e=' + encodeURIComponent(m));
  const name = str(form, 'name').slice(0, 120);
  const phone = normalisePhone(str(form, 'phone'));
  if (!name) fail('Name is required.');
  if (!phone) fail('Enter a valid phone number.');
  const email = opt(form, 'email', 200);
  // The code from the customer's WhatsApp message, when an ambassador sent them.
  let ambassador: string | null = null;
  if (str(form, 'ref')) {
    const a = await ambassadorForStaff(str(form, 'ref'), phone!, email);
    if ('error' in a) fail(a.error); else ambassador = a.id;
  }
  await q(
    `insert into service_leads (source, name, phone, email, organisation, location, services, message, updated_by, ambassador_id)
     values ('manual',$1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [name, phone, email, opt(form, 'organisation', 160), opt(form, 'location', 200), services(form), opt(form, 'message', 4000), admin.id, ambassador]);
  revalidatePath('/admin/leads');
  redirect('/admin/leads?saved=1');
}

export async function updateLead(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'id');
  const status = str(form, 'status');
  if (!UUID.test(id) || !(LEAD_STATUSES as readonly string[]).includes(status)) redirect('/admin/leads?e=' + encodeURIComponent('Could not save that lead.'));
  await q(`update service_leads set status = $2, notes = $3, updated_at = now(), updated_by = $4 where id = $1`,
    [id, status, opt(form, 'notes', 8000), admin.id]);
  revalidatePath('/admin/leads');
  redirect(`/admin/leads?saved=1&status=${encodeURIComponent(str(form, 'filter'))}`);
}

/** Add the ambassador code to a lead that came in without one (for example over WhatsApp). Removing one is for Lord admins. */
export async function setLeadAmbassador(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'id');
  const fail = (m: string) => redirect('/admin/leads?e=' + encodeURIComponent(m));
  if (!UUID.test(id)) fail('Could not find that lead.');
  const lead = await one<{ phone: string; email: string | null; ambassador_id: string | null }>('select phone, email, ambassador_id from service_leads where id = $1', [id]);
  if (!lead) fail('Could not find that lead.');
  if (lead!.ambassador_id) fail('This lead already has an ambassador.');
  const a = await ambassadorForStaff(str(form, 'ref'), lead!.phone, lead!.email);
  if ('error' in a) fail(a.error);
  await q('update service_leads set ambassador_id = $2, updated_at = now(), updated_by = $3 where id = $1 and ambassador_id is null', [id, (a as { id: string }).id, admin.id]);
  // A job already made from this lead picks the ambassador up when it is next saved, or now if it is already done and paid.
  const job = await one<{ id: string }>('select id from service_jobs where lead_id = $1 limit 1', [id]);
  if (job) await syncCommission(job.id);
  revalidatePath('/admin/leads');
  redirect('/admin/leads?saved=1');
}

export async function deleteLead(form: FormData) {
  await requireOwner();
  const id = str(form, 'id');
  if (UUID.test(id)) await q('delete from service_leads where id = $1', [id]);
  revalidatePath('/admin/leads');
  redirect('/admin/leads?saved=1');
}

/** Turn a lead into a job, carrying over the client and what they asked for. Marks the lead won. */
export async function leadToJob(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'id');
  if (!UUID.test(id)) redirect('/admin/leads');
  const lead = await one<{ name: string; phone: string; organisation: string | null; location: string | null; services: string[]; message: string | null }>(
    'select name, phone, organisation, location, services, message from service_leads where id = $1', [id]);
  if (!lead) redirect('/admin/leads');
  const existing = await one<{ id: string }>('select id from service_jobs where lead_id = $1 limit 1', [id]);
  if (existing) redirect(`/admin/jobs?open=${existing.id}#job-${existing.id}`);
  const service = lead.services.join(', ') || null;
  const title = `${lead.services[0] ?? 'Job'} for ${lead.organisation ?? lead.name}`.slice(0, 200);
  const job = await one<{ id: string }>(
    `insert into service_jobs (lead_id, title, service, client_name, client_phone, location, notes, updated_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [id, title, service, lead.organisation ? `${lead.name}, ${lead.organisation}`.slice(0, 160) : lead.name, lead.phone, lead.location, lead.message, admin.id]);
  await q(`update service_leads set status = 'won', updated_at = now(), updated_by = $2 where id = $1`, [id, admin.id]);
  revalidatePath('/admin/leads');
  revalidatePath('/admin/jobs');
  redirect(`/admin/jobs?open=${job!.id}#job-${job!.id}`);
}

// ------------------------------------------------------------------ jobs

function jobFields(form: FormData) {
  const status = str(form, 'status') || 'planned';
  return {
    title: str(form, 'title').slice(0, 200),
    service: opt(form, 'service', 200),
    client_name: str(form, 'client_name').slice(0, 160),
    client_phone: str(form, 'client_phone') ? normalisePhone(str(form, 'client_phone')) : null,
    location: opt(form, 'location', 200),
    status: (JOB_STATUSES as readonly string[]).includes(status) ? status : 'planned',
    start_date: date(form, 'start_date'),
    due_date: date(form, 'due_date'),
    quote_kobo: kobo(form, 'quote'),
    paid_kobo: kobo(form, 'paid') ?? 0,
    labour_kobo: kobo(form, 'labour'),
    assigned_to: opt(form, 'assigned_to', 160),
    notes: opt(form, 'notes', 8000),
  };
}

export async function saveJob(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'id');
  const f = jobFields(form);
  const fail = (m: string) => redirect('/admin/jobs?e=' + encodeURIComponent(m) + (id ? `&open=${id}` : ''));
  if (!f.title) fail('Give the job a title.');
  if (!f.client_name) fail('Client name is required.');
  if (str(form, 'client_phone') && !f.client_phone) fail('That phone number does not look right.');
  if (f.labour_kobo != null && f.quote_kobo != null && f.labour_kobo > f.quote_kobo) fail('The labour part cannot be more than the whole quote.');
  const vals = [f.title, f.service, f.client_name, f.client_phone, f.location, f.status, f.start_date, f.due_date, f.quote_kobo, f.paid_kobo, f.assigned_to, f.notes, admin.id, f.labour_kobo];
  let jobId = id;
  if (id) {
    if (!UUID.test(id)) redirect('/admin/jobs');
    await q(
      `update service_jobs set title=$1, service=$2, client_name=$3, client_phone=$4, location=$5, status=$6, start_date=$7, due_date=$8,
              quote_kobo=$9, paid_kobo=$10, assigned_to=$11, notes=$12, updated_by=$13, labour_kobo=$14, updated_at=now() where id=$15`, [...vals, id]);
  } else {
    jobId = (await one<{ id: string }>(
      `insert into service_jobs (title, service, client_name, client_phone, location, status, start_date, due_date, quote_kobo, paid_kobo, assigned_to, notes, updated_by, labour_kobo)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`, vals))!.id;
  }
  // An ambassador's commission follows the job: worked out once it is done and paid in full.
  await syncCommission(jobId);
  revalidatePath('/admin/jobs');
  redirect('/admin/jobs?saved=1');
}

export async function deleteJob(form: FormData) {
  await requireOwner();
  const id = str(form, 'id');
  if (UUID.test(id)) {
    // A job with an ambassador's commission keeps its record; cancel the commission first.
    await q(`delete from commissions where job_id = $1 and status = 'cancelled'`, [id]);
    if (await one('select 1 from commissions where job_id = $1', [id])) {
      redirect('/admin/jobs?e=' + encodeURIComponent('This job has an ambassador commission. Cancel it on the Ambassadors page first.') + `&open=${id}`);
    }
    await q('delete from service_jobs where id = $1', [id]);
  }
  revalidatePath('/admin/jobs');
  redirect('/admin/jobs?saved=1');
}
