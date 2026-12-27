'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { one } from '@/lib/db';
import { requireOwner } from '@/lib/auth';
import { str } from '@/lib/format';
import { logActivity } from '@/lib/activity';
import { maskCode } from '@/lib/code-check';

const UUID = /^[0-9a-f-]{36}$/;

/** A Lord admin says a flagged code is fine (a hand sale, a test, a gift). The reason is kept and shown. */
export async function settleFlag(form: FormData) {
  const admin = await requireOwner();
  const id = str(form, 'id');
  const reason = str(form, 'reason').replace(/\s+/g, ' ').slice(0, 300);
  if (!UUID.test(id)) redirect('/admin/activity');
  // Only someone who gets security alerts sees the code check, so only they can settle a flag.
  const sec = await one<{ ok: boolean }>('select gets_security_alerts ok from admins where id = $1', [admin.id]);
  if (!sec?.ok) redirect('/admin/activity');
  if (reason.length < 3) redirect('/admin/activity?e=' + encodeURIComponent('Say why it is fine, for example "hand sale, paid cash".'));
  const f = await one<{ name: string; lodge_id: string }>(
    `update code_flags set resolved_at = now(), resolved_by = $2, reason = $3 where id = $1 and resolved_at is null returning name, lodge_id`,
    [id, admin.id, reason]);
  if (f) await logActivity(admin.id, 'code_flag', `Said code ${maskCode(f.name)} is fine: ${reason}`, { lodgeId: f.lodge_id });
  revalidatePath('/admin/activity');
  redirect('/admin/activity?saved=1');
}
