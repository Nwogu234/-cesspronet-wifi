'use server';
import bcrypt from 'bcryptjs';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { one, q } from '@/lib/db';
import { requireAdmin, requireOwner, signOutAdmin, startAdminSession } from '@/lib/auth';
import { parseCodes } from '@/lib/csv';
import { naira, normalisePhone, str } from '@/lib/format';
import { setTestModeCookie, testMode } from '@/lib/mode';
import { recordAttempt, tooManyFails } from '@/lib/attempts';
import { logActivity } from '@/lib/activity';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
const UUID = /^[0-9a-f-]{36}$/;

const ADMIN_MIN_PASSWORD = 10;

// security-reviewed: the login itself; checks the password, no session yet.
export async function adminLogin(form: FormData) {
  const who = str(form, 'email').toLowerCase().slice(0, 200);
  const password = String(form.get('password') ?? '');
  const phone = who.includes('@') ? null : normalisePhone(who);
  // A login of its own (email + admin password), or one linked to a customer account
  // (that account's current email or phone, and its password).
  const rows = await q<{ id: string; hash: string | null; customer_id: string | null }>(
    `select a.id, coalesce(c.password_hash, a.password_hash) hash, a.customer_id
       from admins a left join customers c on c.id = a.customer_id
      where a.active and a.role <> 'agent' and (  -- an agent never signs in here; it has a token only
            (a.customer_id is null and a.email = $1)
         or (a.customer_id is not null and (lower(c.email) = $1 or ($2::text is not null and c.phone = $2))))`, [who, phone]);
  // Linked logins share the wrong-password counter with the customer login (/login).
  const keys = [phone ?? who, ...rows.filter((r) => r.customer_id).map((r) => `customer:${r.customer_id}`)];
  if (await tooManyFails(keys)) redirect('/admin/login?e=wait');
  let match: { id: string; customer_id: string | null } | null = null;
  for (const r of rows) if (r.hash && await bcrypt.compare(password, r.hash)) { match = r; break; }
  if (rows.length === 0) await bcrypt.compare(password, DUMMY_HASH); // same time whether or not the login exists
  await recordAttempt(keys, Boolean(match));
  if (!match) redirect('/admin/login?e=1');
  // Customer passwords may be as short as 6; admin needs a stronger one.
  if (match.customer_id && password.length < ADMIN_MIN_PASSWORD) redirect('/admin/login?e=short');
  await logActivity(match.id, 'sign_in', 'Signed in to admin (password)');
  await startAdminSession(match.id); // asks for the two-step code, or TOTP setup, when needed
}

// security-reviewed: only clears the caller's own admin cookie.
export async function adminLogout() {
  await signOutAdmin();
  await setTestModeCookie(false);
  redirect('/admin/login');
}

export async function uploadCodes(form: FormData) {
  const admin = await requireAdmin();
  const file = form.get('file');
  let text = str(form, 'pasted');
  let source = 'paste';
  if (file instanceof File && file.size > 0) {
    if (file.size > 2_000_000) redirect('/admin/upload?e=' + encodeURIComponent('File is too big (2 MB limit).'));
    text = await file.text();
    source = file.name.slice(0, 120);
  }
  const rows = parseCodes(text, { lodge: str(form, 'lodge'), plan: str(form, 'plan'), batch: str(form, 'batch') });
  if (rows.length === 0) redirect('/admin/upload?e=' + encodeURIComponent('No codes found. Choose a file or paste codes.'));
  if (rows.length > 5000) redirect('/admin/upload?e=' + encodeURIComponent('Too many rows. Upload at most 5,000 at a time.'));
  // Never guess a lodge or plan: a code stocked at the wrong lodge gets sold to a guest it does not work for.
  if (rows.some((r) => !r.lodge || !r.plan)) redirect('/admin/upload?e=' + encodeURIComponent('Choose the lodge and the plan before uploading (or put lodge and plan columns in the file). Nothing was uploaded.'));
  await one('select import_codes($1::jsonb, $2, $3, $4)', [JSON.stringify(rows), admin.id, source, await testMode()]);
  const batch = await one<{ id: string; accepted: number; rejected: number }>('select id, accepted, rejected from import_batches where uploaded_by = $1 order by created_at desc limit 1', [admin.id]);
  await logActivity(admin.id, 'codes_upload', `Uploaded codes: ${batch?.accepted ?? 0} added, ${batch?.rejected ?? 0} refused`, { detail: { batch: batch?.id } });
  revalidatePath('/admin/stock');
  redirect(`/admin/upload?report=${batch!.id}`);
}

const UNIT_MINUTES: Record<string, number> = { hour: 60, day: 1440, week: 10080, month: 43200 };

/** "3" + "hour" becomes 180 minutes and the label "3 hours". A month counts as 30 days. */
function duration(value: number | null, unit: string): { duration_label: string; duration_minutes: number | null } {
  if (!value || !UNIT_MINUTES[unit]) return { duration_label: '', duration_minutes: null };
  return { duration_label: `${value} ${unit}${value === 1 ? '' : 's'}`, duration_minutes: value * UNIT_MINUTES[unit] };
}

function planFields(form: FormData) {
  const price = Math.round(Number(str(form, 'price')) * 100);
  const int = (k: string) => { const n = parseInt(str(form, k), 10); return Number.isFinite(n) && n > 0 ? n : null; };
  return {
    name: str(form, 'name'),
    price,
    ...duration(int('duration_value'), str(form, 'duration_unit')),
    data_label: str(form, 'data_label') || null,
    speed_label: str(form, 'speed_label') || null,
    devices: int('devices') ?? 1,
    router_profile_name: str(form, 'router_profile_name') || str(form, 'name'),
    device_profile_name: str(form, 'device_profile_name') || null,
    low_stock_threshold: int('low_stock_threshold') ?? 0,
    active: form.get('active') === 'on',
    points_cost: int('points_cost'),   // empty = cannot be taken with CessPoints
  };
}

export async function savePlan(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'id');
  const lodge = str(form, 'lodge_id');
  const f = planFields(form);
  const fail = (m: string) => redirect('/admin/plans?e=' + encodeURIComponent(m));
  if (!f.name) fail('Plan name is required.');
  if (!f.duration_minutes) fail('Enter how long the plan lasts, for example 3 hours.');
  if (!(f.price > 0)) fail('Price must be more than zero.');
  if (f.devices > 10) fail('Devices must be 10 or fewer.');
  const vals = [f.name, f.price, f.duration_label, f.duration_minutes, f.data_label, f.speed_label, f.devices,
    f.router_profile_name, f.device_profile_name, f.low_stock_threshold, f.active, f.points_cost];
  try {
    if (id) {
      if (!UUID.test(id)) fail('Bad plan.');
      await q(`update plans set name=$1, price_kobo=$2, duration_label=$3, duration_minutes=$4, data_label=$5, speed_label=$6,
               devices=$7, router_profile_name=$8, device_profile_name=$9, low_stock_threshold=$10, active=$11, points_cost=$12, updated_at=now()
               where id=$13`, [...vals, id]);
    } else {
      if (!UUID.test(lodge)) fail('Choose a lodge.');
      await q(`insert into plans (name, price_kobo, duration_label, duration_minutes, data_label, speed_label, devices,
               router_profile_name, device_profile_name, low_stock_threshold, active, points_cost, lodge_id)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [...vals, lodge]);
    }
  } catch (e) {
    if ((e as { code?: string }).code === '23505') fail('That lodge already has a plan with this name.');
    throw e;
  }
  await logActivity(admin.id, 'plan', `${id ? 'Changed' : 'Added'} plan "${f.name}": ${naira(f.price)}${f.active ? '' : ', not on sale'}`,
    { lodgeId: id ? null : lodge, detail: { plan: id || null, profile: f.router_profile_name } });
  revalidatePath('/admin/plans');
  redirect('/admin/plans?saved=1');
}

/** Removes a plan and its unsold codes. Only allowed while it has no sales, so history is never lost. */
export async function deletePlan(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'id');
  if (!UUID.test(id)) redirect('/admin/plans');
  const sold = await one<{ n: string }>('select count(*) n from orders where plan_id = $1', [id]);
  if (Number(sold?.n) > 0) {
    redirect('/admin/plans?e=' + encodeURIComponent('This plan has sales, so it cannot be deleted. Untick "On sale" instead and it disappears from the site.'));
  }
  await q('delete from disable_tasks where code_id in (select id from codes where plan_id = $1)', [id]);
  const gone = await one<{ name: string; lodge_id: string; n: string }>(
    `select p.name, p.lodge_id, (select count(*) from codes where plan_id = p.id) n from plans p where p.id = $1`, [id]);
  await q('delete from codes where plan_id = $1', [id]);
  await q('delete from plans where id = $1', [id]);
  if (gone) await logActivity(admin.id, 'plan', `Deleted plan "${gone.name}" and its ${gone.n} unsold codes`, { lodgeId: gone.lodge_id });
  revalidatePath('/', 'layout');
  redirect('/admin/plans?saved=1');
}

export async function saveLodge(form: FormData) {
  const admin = await requireOwner();
  const name = str(form, 'name');
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!name || !slug) redirect('/admin/lodges?e=' + encodeURIComponent('Lodge name is required.'));
  try {
    await q('insert into lodges (name, slug, router_identity, hotspot_login_url) values ($1,$2,$3,$4)',
      [name, slug, str(form, 'router_identity') || null, loginUrl(form)]);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') redirect('/admin/lodges?e=' + encodeURIComponent('That lodge already exists.'));
    throw e;
  }
  await logActivity(admin.id, 'lodge', `Added lodge "${name}"`);
  redirect('/admin/lodges?saved=1');
}

function loginUrl(form: FormData): string | null {
  const v = str(form, 'hotspot_login_url');
  if (!v) return null;
  if (!/^https?:\/\/[^\s?#]+$/.test(v)) redirect('/admin/lodges?e=' + encodeURIComponent('Login page address must look like http://10.5.50.1/login'));
  return v;
}

export async function updateLodge(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'id');
  const name = str(form, 'name');
  if (!UUID.test(id) || !name) redirect('/admin/lodges?e=' + encodeURIComponent('Lodge name is required.'));
  try {
    await q('update lodges set name = $2, router_identity = $3, hotspot_login_url = $4, active = $5 where id = $1',
      [id, name, str(form, 'router_identity') || null, loginUrl(form), form.get('active') === 'on']);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') redirect('/admin/lodges?e=' + encodeURIComponent('Another lodge already has that name.'));
    throw e;
  }
  await logActivity(admin.id, 'lodge', `Changed lodge "${name}"${form.get('active') === 'on' ? '' : ' (switched off)'}`, { lodgeId: id });
  revalidatePath('/', 'layout');
  redirect('/admin/lodges?saved=1');
}

/** Removes a lodge completely. Only allowed while it has no sales, so history is never lost. */
export async function deleteLodge(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'id');
  if (!UUID.test(id)) redirect('/admin/lodges');
  const sold = await one<{ n: string }>('select count(*) n from orders where lodge_id = $1', [id]);
  if (Number(sold?.n) > 0) {
    redirect('/admin/lodges?e=' + encodeURIComponent('This lodge has sales, so it cannot be deleted. Switch it off instead and it disappears from the site.'));
  }
  await q('delete from disable_tasks where code_id in (select id from codes where lodge_id = $1)', [id]);
  await q('delete from codes where lodge_id = $1', [id]);
  await q('delete from plans where lodge_id = $1', [id]);
  const lodge = await one<{ name: string }>('select name from lodges where id = $1', [id]);
  await q('delete from lodges where id = $1', [id]);
  await logActivity(admin.id, 'lodge', `Deleted lodge "${lodge?.name ?? '?'}"`);
  revalidatePath('/', 'layout');
  redirect('/admin/lodges?saved=1');
}

export async function revokeCode(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'code_id');
  const reason = str(form, 'reason') || 'revoked by admin';
  if (UUID.test(id)) {
    await q('select revoke_code($1, $2, $3)', [id, reason.slice(0, 200), admin.id]);
    const c = await one<{ lodge_id: string; plan: string }>('select c.lodge_id, p.name plan from codes c join plans p on p.id = c.plan_id where c.id = $1', [id]);
    await logActivity(admin.id, 'codes_revoke', `Revoked a ${c?.plan ?? ''} code`, { lodgeId: c?.lodge_id, detail: { code: id } });
  }
  redirect(str(form, 'back') === 'sales' ? '/admin/sales' : '/admin/disable');
}

export async function markDisabled(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'task_id');
  if (UUID.test(id)) await q('update disable_tasks set done_at = now(), done_by = $2 where id = $1 and done_at is null', [id, admin.id]);
  redirect('/admin/disable');
}

export async function markRefunded(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'order_id');
  if (UUID.test(id)) {
    const o = await one<{ amount_kobo: number; lodge_id: string; reference: string }>(
      `update orders set status = 'refunded' where id = $1 and status = 'refund_needed' returning amount_kobo, lodge_id, reference`, [id]);
    if (o) await logActivity(admin.id, 'refund', `Marked order ${o.reference} refunded, ${naira(o.amount_kobo)}`, { lodgeId: o.lodge_id });
  }
  redirect('/admin/sales');
}

export async function expireBatch(form: FormData) {
  const admin = await requireAdmin();
  const lodge = str(form, 'lodge_id'), batch = str(form, 'batch');
  if (UUID.test(lodge) && batch) {
    const n = await q(`update codes set state = 'expired_stock', held_until = null, order_id = null
              where lodge_id = $1 and batch = $2 and state = 'unused' and is_test = $3 returning id`, [lodge, batch, await testMode()]);
    await logActivity(admin.id, 'codes_expire', `Took ${n.length} unsold codes of batch ${batch.slice(0, 60)} off sale`, { lodgeId: lodge });
  }
  redirect('/admin/stock');
}

/** Staff-only switch between production data and labelled test data. Affects this login only. */
export async function setTestMode(form: FormData) {
  const admin = await requireAdmin();
  await setTestModeCookie(str(form, 'on') === '1');
  await logActivity(admin.id, 'test_mode', str(form, 'on') === '1' ? 'Switched to test mode' : 'Switched back to real sales');
  revalidatePath('/', 'layout');
  redirect('/admin');
}
