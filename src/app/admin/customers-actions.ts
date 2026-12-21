'use server';
import { requireAdmin } from '@/lib/auth';
import { one } from '@/lib/db';
import { str } from '@/lib/format';
import { staffResetLink } from '@/lib/account';

export type ResetState = { link?: string; wa?: string; error?: string } | null;

/** Staff make a 24-hour reset link after checking the customer's identity (for accounts with no confirmed email). */
export async function makeResetLink(_prev: ResetState, form: FormData): Promise<ResetState> {
  const admin = await requireAdmin();
  const id = str(form, 'id');
  if (!/^[0-9a-f-]{36}$/.test(id)) return { error: 'Unknown customer.' };
  const c = await one<{ phone: string; full_name: string }>('select phone, full_name from customers where id = $1', [id]);
  if (!c) return { error: 'Unknown customer.' };
  const link = await staffResetLink(id, admin.id);
  const text = `Hello ${c.full_name.split(' ')[0]}, here is your Cesspro Networks WiFi password reset link. It works once, for 24 hours: ${link}`;
  return { link, wa: `https://wa.me/${c.phone}?text=${encodeURIComponent(text)}` };
}
