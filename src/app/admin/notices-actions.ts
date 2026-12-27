'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { one, q } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { str } from '@/lib/format';
import { NOTICE_KINDS, sendNotice } from '@/lib/push';

const UUID = /^[0-9a-f-]{36}$/;
const back = (m: string, ok = false) => redirect('/admin/notices?' + (ok ? 'ok=' : 'e=') + encodeURIComponent(m));

/** A datetime-local value ("2026-12-21T20:00") is Nigeria time, which is UTC+1 all year. */
function lagosTime(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const d = new Date(`${v}:00+01:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function createNotice(form: FormData) {
  const admin = await requireAdmin();
  const kind = str(form, 'kind');
  if (!NOTICE_KINDS.some((k) => k.value === kind)) back('Choose what kind of notice this is.');
  const lodgeRaw = str(form, 'lodge');
  const lodge = lodgeRaw && lodgeRaw !== 'all' ? lodgeRaw : null;
  if (lodge && !UUID.test(lodge)) back('Choose a lodge.');
  const title = str(form, 'title').slice(0, 80);
  const body = str(form, 'body').slice(0, 600);
  if (!title) back('Write a short title.');
  let link = str(form, 'link');
  if (link && !/^\/([^/\\].*)?$/.test(link)) back('The link must be a page on this site, starting with /, for example /wifi');
  const showOnSite = form.get('show_on_site') === 'on';
  const starts = str(form, 'starts_at') ? lagosTime(str(form, 'starts_at')) : new Date();
  const ends = str(form, 'ends_at') ? lagosTime(str(form, 'ends_at')) : null;
  if (!starts || (str(form, 'ends_at') && !ends)) back('Check the dates and times.');
  if (ends && ends <= starts!) back('The end time must be after the start time.');
  const push = str(form, 'push');
  let pushAt: Date | null = null;
  if (push === 'now') pushAt = new Date();
  else if (push === 'later') {
    pushAt = lagosTime(str(form, 'push_at'));
    if (!pushAt) back('Choose when to send the notification.');
  }
  const sendPush = form.get('send_push') === 'on';
  const sendEmail = form.get('send_email') === 'on';
  if (pushAt && !sendPush && !sendEmail) back('Tick phones, email or both, so the message has somewhere to go.');
  if (!showOnSite && !pushAt) back('Tick "Show on the WiFi site" or choose to send a notification, otherwise nobody sees it.');
  if (!link) link = '';
  const row = await one<{ id: string }>(
    `insert into notices (kind, lodge_id, title, body, link_url, show_on_site, starts_at, ends_at, push_at, send_push, send_email, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
    [kind, lodge, title, body, link || null, showOnSite, starts, ends, pushAt, sendPush, sendEmail, admin.id]);
  await logActivity(admin.id, 'notice', `Made a notice: "${title.slice(0, 80)}"${push === 'now' ? ', sent now' : ''}`, { lodgeId: lodge });
  let msg = 'Saved.';
  if (push === 'now') {
    const r = await sendNotice(row!.id);
    if (r) {
      const parts: string[] = [];
      if (sendPush) parts.push(`${r.push.sent} phone${r.push.sent === 1 ? '' : 's'}${r.push.failed ? ` (${r.push.failed} could not be reached)` : ''}`);
      if (sendEmail) parts.push(`${r.email.sent} email${r.email.sent === 1 ? '' : 's'}${r.email.failed ? ` (${r.email.failed} failed)` : ''}`);
      msg = `Saved and sent to ${parts.join(' and ')}.`;
    }
  } else if (pushAt) msg = 'Saved. The notification will go out at the time you chose.';
  revalidatePath('/admin/notices');
  back(msg, true);
}

export async function endNotice(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'id');
  if (!UUID.test(id)) back('Unknown notice.');
  await q('update notices set ended_at = now() where id = $1 and ended_at is null', [id]);
  await logActivity(admin.id, 'notice', 'Ended a notice', { detail: { notice: id } });
  revalidatePath('/admin/notices');
  back('Ended. It no longer shows on the site, and an unsent notification will not go out.', true);
}

export async function deleteNotice(form: FormData) {
  const admin = await requireAdmin();
  const id = str(form, 'id');
  if (!UUID.test(id)) back('Unknown notice.');
  await q('delete from notices where id = $1', [id]);
  await logActivity(admin.id, 'notice', 'Deleted a notice', { detail: { notice: id } });
  revalidatePath('/admin/notices');
  back('Deleted.', true);
}

export async function setReminders(form: FormData) {
  const admin = await requireAdmin();
  for (const key of ['plan_reminders', 'comeback_reminders']) {
    await q(`insert into settings (key, value, updated_at) values ($1, $2, now())
             on conflict (key) do update set value = excluded.value, updated_at = now()`, [key, form.get(key) === 'on' ? 'on' : 'off']);
  }
  revalidatePath('/admin/notices');
  await logActivity(admin.id, 'notice', 'Changed reminder settings');
  back('Reminder settings saved.', true);
}
