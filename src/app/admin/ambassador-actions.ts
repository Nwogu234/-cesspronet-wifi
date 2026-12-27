'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { one, q } from '@/lib/db';
import { requireOwner } from '@/lib/auth';
import { str } from '@/lib/format';
import { testMode } from '@/lib/mode';
import { adjust } from '@/lib/points';
import { alertLordAdmins } from '@/lib/notify';
import { logActivity } from '@/lib/activity';

// Money and points decisions are for Lord admins only (Clemence and Paschal), the default chosen on 27 Dec 2026.
const UUID = /^[0-9a-f-]{36}$/;
const back = (m: string, tab = 'pay') => redirect(`/admin/ambassadors?tab=${tab}&` + (m ? 'e=' + encodeURIComponent(m) : 'saved=1'));

export async function setAmbassadorStatus(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'id');
  const status = str(form, 'status');
  if (!UUID.test(id) || !['active', 'paused'].includes(status)) back('Could not change that ambassador.', 'people');
  await q('update ambassadors set status = $2, paused_by = $3, updated_at = now() where id = $1', [id, status, status === 'paused' ? admin.id : null]);
  await logActivity(admin.id, 'ambassador', status === 'paused' ? 'Paused an ambassador' : 'Turned an ambassador back on', { detail: { ambassador: id } });
  revalidatePath('/admin/ambassadors');
  back('', 'people');
}

/** Approve a waiting commission once its 14 days have passed. The amount can be corrected first, with a reason. */
export async function approveCommission(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'id');
  if (!UUID.test(id)) back('Could not find that commission.');
  const raw = str(form, 'amount').replace(/[,\s₦]/g, '');
  const amount = raw ? Math.round(Number(raw) * 100) : null;
  const note = str(form, 'note').slice(0, 500) || null;
  if (raw && !(Number.isFinite(amount) && amount! >= 0)) back('That amount does not look right.');
  const c = await one<{ amount_kobo: string; payable_from: Date; status: string }>('select amount_kobo, payable_from, status from commissions where id = $1', [id]);
  if (!c || c.status !== 'waiting') back('That commission is not waiting for approval.');
  if (new Date(c!.payable_from) > new Date()) back('The 14-day wait after full payment has not passed yet.');
  if (amount !== null && amount !== Number(c!.amount_kobo) && !note) back('Say why the amount changed, in the note.');
  await q(`update commissions set status = 'approved', approved_by = $2, approved_at = now(), amount_kobo = coalesce($3, amount_kobo),
                  note = coalesce($4, note), updated_at = now() where id = $1 and status = 'waiting'`, [id, admin.id, amount, note]);
  await logActivity(admin.id, 'commission', `Approved a commission of ₦${((amount ?? Number(c!.amount_kobo)) / 100).toLocaleString('en-NG')}${amount !== null && amount !== Number(c!.amount_kobo) ? ' (amount changed)' : ''}`, { detail: { commission: id } });
  revalidatePath('/admin/ambassadors');
  back('');
}

/** After sending the bank transfer: record it as paid, with the transfer reference. */
export async function markCommissionPaid(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'id');
  const ref = str(form, 'transfer_ref').slice(0, 120);
  if (!UUID.test(id)) back('Could not find that commission.');
  if (!ref) back('Enter the bank transfer reference, so the payment can be traced.');
  const done = await one<{ amount_kobo: string }>(
    `update commissions set status = 'paid', paid_by = $2, paid_at = now(), transfer_ref = $3, updated_at = now()
      where id = $1 and status = 'approved' returning amount_kobo`, [id, admin.id, ref]);
  if (!done) back('Only an approved commission can be marked paid.');
  await logActivity(admin.id, 'commission', `Marked a commission of ₦${(Number(done!.amount_kobo) / 100).toLocaleString('en-NG')} paid`, { detail: { commission: id } });
  await alertLordAdmins('Commission marked paid', `A Cesspro Ambassador commission was marked paid (transfer ${ref}). Check /admin/ambassadors.`, admin.id).catch(() => {});
  revalidatePath('/admin/ambassadors');
  back('');
}

export async function cancelCommission(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'id');
  const note = str(form, 'note').slice(0, 500);
  if (!UUID.test(id)) back('Could not find that commission.');
  if (!note) back('Say why it is cancelled, in the note.');
  await q(`update commissions set status = 'cancelled', approved_at = null, approved_by = null, note = $2, updated_at = now()
            where id = $1 and status in ('waiting', 'approved')`, [id, `${note} (cancelled by a Lord admin)`]);
  await logActivity(admin.id, 'commission', 'Cancelled a commission', { detail: { commission: id } });
  revalidatePath('/admin/ambassadors');
  back('');
}

/** Take an ambassador off a lead, for example a customer Cesspro already had. Its waiting commission goes too. */
export async function unlinkLead(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'id');
  if (!UUID.test(id)) redirect('/admin/leads');
  await q(`update commissions set status = 'cancelled', approved_at = null, approved_by = null,
                  note = coalesce(note || ' | ', '') || 'ambassador removed from the lead', updated_at = now()
            where status in ('waiting', 'approved') and job_id in (select id from service_jobs where lead_id = $1)`, [id]);
  await q('update service_leads set ambassador_id = null, updated_at = now() where id = $1', [id]);
  await logActivity(admin.id, 'lead', 'Took an ambassador off a lead', { detail: { lead: id } });
  revalidatePath('/admin/leads');
  redirect('/admin/leads?saved=1');
}

/** Add or take away CessPoints for one customer, with a reason. Uses test points while test mode is on. */
export async function adjustPoints(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'customer_id');
  const pts = parseInt(str(form, 'points'), 10);
  const note = str(form, 'note').slice(0, 300);
  // Back to that user's Points tab (the id is checked against the UUID pattern before it goes in the address).
  const to = (m: string) => redirect(UUID.test(id) ? `/admin/users/${id}?tab=points&pts=${encodeURIComponent(m)}` : '/admin/users');
  if (!UUID.test(id) || !Number.isFinite(pts) || pts === 0 || Math.abs(pts) > 100000) to('Enter a number of points, for example 200 or -200.');
  if (!note) to('Say why, so the customer and the team can see it.');
  const r = await adjust(id, pts, note, admin.id, await testMode());
  if (r === 'ok') await logActivity(admin.id, 'points', `${pts > 0 ? 'Added' : 'Took away'} ${Math.abs(pts)} CessPoints for a customer`, { detail: { customer: id } });
  to(r === 'ok' ? 'Points updated.' : 'They do not have that many points to take away.');
}

/** Set the lodge where a student can use their CessPoints (after their first purchase only staff can change it). */
export async function setMainLodge(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'customer_id');
  const lodge = str(form, 'lodge_id');
  const to = (m: string) => redirect(UUID.test(id) ? `/admin/users/${id}?tab=points&pts=${encodeURIComponent(m)}` : '/admin/users');
  if (!UUID.test(id) || !UUID.test(lodge)) to('Choose a lodge.');
  const r = await one('update customers set main_lodge_id = l.id from lodges l where customers.id = $1 and l.id = $2 and l.active returning customers.id', [id, lodge]);
  if (r) await logActivity(admin.id, 'points', 'Changed a customer\'s main lodge', { lodgeId: lodge, detail: { customer: id } });
  to(r ? 'Main lodge saved.' : 'Could not change the main lodge.');
}
