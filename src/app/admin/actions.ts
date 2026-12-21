'use server';
import bcrypt from 'bcryptjs';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { one, q } from '@/lib/db';
import { requireAdmin, requireOwner, signInAdmin, signOutAdmin } from '@/lib/auth';
import { parseCodes } from '@/lib/csv';
import { str } from '@/lib/format';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
const UUID = /^[0-9a-f-]{36}$/;

export async function adminLogin(form: FormData) {
  const email = str(form, 'email').toLowerCase();
  const row = await one<{ id: string; password_hash: string }>('select id, password_hash from admins where email = $1 and active', [email]);
  const ok = await bcrypt.compare(String(form.get('password') ?? ''), row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) redirect('/admin/login?e=1');
  await signInAdmin(row.id);
  redirect('/admin');
}

export async function adminLogout() {
  await signOutAdmin();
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
  await one('select import_codes($1::jsonb, $2, $3)', [JSON.stringify(rows), admin.id, source]);
  const batch = await one<{ id: string }>('select id from import_batches where uploaded_by = $1 order by created_at desc limit 1', [admin.id]);
  revalidatePath('/admin');
  redirect(`/admin/upload?report=${batch!.id}`);
}

function planFields(form: FormData) {
  const price = Math.round(Number(str(form, 'price')) * 100);
  const int = (k: string) => { const n = parseInt(str(form, k), 10); return Number.isFinite(n) && n > 0 ? n : null; };
  return {
    name: str(form, 'name'),
    price,
    duration_label: str(form, 'duration_label'),
    duration_minutes: int('duration_minutes'),
    data_label: str(form, 'data_label') || null,
    speed_label: str(form, 'speed_label') || null,
    devices: int('devices') ?? 1,
    router_profile_name: str(form, 'router_profile_name') || str(form, 'name'),
    device_profile_name: str(form, 'device_profile_name') || null,
    low_stock_threshold: int('low_stock_threshold') ?? 0,
    active: form.get('active') === 'on',
  };
}

export async function savePlan(form: FormData) {
  await requireAdmin();
  const id = str(form, 'id');
  const lodge = str(form, 'lodge_id');
  const f = planFields(form);
  const fail = (m: string) => redirect('/admin/plans?e=' + encodeURIComponent(m));
  if (!f.name || !f.duration_label) fail('Plan name and duration are required.');
  if (!(f.price > 0)) fail('Price must be more than zero.');
  if (f.devices > 10) fail('Devices must be 10 or fewer.');
  const vals = [f.name, f.price, f.duration_label, f.duration_minutes, f.data_label, f.speed_label, f.devices,
    f.router_profile_name, f.device_profile_name, f.low_stock_threshold, f.active];
  try {
    if (id) {
      if (!UUID.test(id)) fail('Bad plan.');
      await q(`update plans set name=$1, price_kobo=$2, duration_label=$3, duration_minutes=$4, data_label=$5, speed_label=$6,
               devices=$7, router_profile_name=$8, device_profile_name=$9, low_stock_threshold=$10, active=$11, updated_at=now()
               where id=$12`, [...vals, id]);
    } else {
      if (!UUID.test(lodge)) fail('Choose a lodge.');
      await q(`insert into plans (name, price_kobo, duration_label, duration_minutes, data_label, speed_label, devices,
               router_profile_name, device_profile_name, low_stock_threshold, active, lodge_id)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [...vals, lodge]);
    }
  } catch (e) {
    if ((e as { code?: string }).code === '23505') fail('That lodge already has a plan with this name.');
    throw e;
  }
  revalidatePath('/admin/plans');
  redirect('/admin/plans?saved=1');
}

export async function saveLodge(form: FormData) {
  await requireOwner();
  const name = str(form, 'name');
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!name || !slug) redirect('/admin/plans?e=' + encodeURIComponent('Lodge name is required.'));
  try {
    await q('insert into lodges (name, slug, router_identity) values ($1,$2,$3)', [name, slug, str(form, 'router_identity') || null]);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') redirect('/admin/plans?e=' + encodeURIComponent('That lodge already exists.'));
    throw e;
  }
  redirect('/admin/plans?saved=1');
}

export async function revokeCode(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'code_id');
  const reason = str(form, 'reason') || 'revoked by admin';
  if (UUID.test(id)) await q('select revoke_code($1, $2, $3)', [id, reason.slice(0, 200), admin.id]);
  redirect(str(form, 'back') === 'sales' ? '/admin/sales' : '/admin/disable');
}

export async function markDisabled(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'task_id');
  if (UUID.test(id)) await q('update disable_tasks set done_at = now(), done_by = $2 where id = $1 and done_at is null', [id, admin.id]);
  redirect('/admin/disable');
}

export async function markRefunded(form: FormData) {
  await requireOwner();
  const id = str(form, 'order_id');
  if (UUID.test(id)) await q(`update orders set status = 'refunded' where id = $1 and status = 'refund_needed'`, [id]);
  redirect('/admin/sales');
}

export async function expireBatch(form: FormData) {
  await requireAdmin();
  const lodge = str(form, 'lodge_id'), batch = str(form, 'batch');
  if (UUID.test(lodge) && batch) {
    await q(`update codes set state = 'expired_stock', held_until = null, order_id = null
              where lodge_id = $1 and batch = $2 and state = 'unused'`, [lodge, batch]);
  }
  redirect('/admin');
}
