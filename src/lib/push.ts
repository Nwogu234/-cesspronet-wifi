import 'server-only';
import { sendNotification, WebPushError } from 'web-push';
import { one, q } from './db';
import { siteUrl } from './paystack';
import { emailConfigured, sendAlertEmails, type AlertEmail } from './email';

export type NoticeKind = 'maintenance' | 'outage' | 'promo' | 'info';
export const NOTICE_KINDS: { value: NoticeKind; label: string }[] = [
  { value: 'maintenance', label: 'Planned maintenance' },
  { value: 'outage', label: 'Outage (WiFi is down now)' },
  { value: 'promo', label: 'Promotion or offer' },
  { value: 'info', label: 'General news' },
];

/** Push services that browsers use. Subscriptions pointing anywhere else are refused, so the server never posts to a URL a visitor chose. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.apple\.com$/];
export function allowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.some((r) => r.test(u.hostname));
  } catch {
    return false;
  }
}

export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY || null;
export const pushConfigured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };
export type Payload = { title: string; body: string; url: string; tag?: string };

/** Sends one payload to many subscriptions. Gone subscriptions are deleted; others that keep failing are dropped after 5 tries. */
export async function sendToSubs(subs: Sub[], payload: Payload): Promise<{ sent: number; failed: number }> {
  if (!pushConfigured() || subs.length === 0) return { sent: 0, failed: 0 };
  const vapidDetails = {
    subject: process.env.VAPID_SUBJECT || siteUrl(),
    publicKey: process.env.VAPID_PUBLIC_KEY!,
    privateKey: process.env.VAPID_PRIVATE_KEY!,
  };
  const body = JSON.stringify(payload);
  let sent = 0, failed = 0;
  const ok: string[] = [], gone: string[] = [], bad: string[] = [];
  for (let i = 0; i < subs.length; i += 50) {
    await Promise.all(subs.slice(i, i + 50).map(async (s) => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { vapidDetails, TTL: 12 * 3600, urgency: 'normal', timeout: 10_000 });
        sent++; ok.push(s.id);
      } catch (e) {
        failed++;
        const code = e instanceof WebPushError ? e.statusCode : 0;
        (code === 404 || code === 410 ? gone : bad).push(s.id);
        if (!(code === 404 || code === 410)) console.warn('[push] send failed', code, String(e).slice(0, 200));
      }
    }));
  }
  if (ok.length) await q('update push_subscriptions set last_sent_at = now(), fail_count = 0 where id = any($1::uuid[])', [ok]);
  if (gone.length) await q('delete from push_subscriptions where id = any($1::uuid[])', [gone]);
  if (bad.length) {
    await q('update push_subscriptions set fail_count = fail_count + 1 where id = any($1::uuid[])', [bad]);
    await q('delete from push_subscriptions where fail_count >= 5');
  }
  return { sent, failed };
}

/**
 * Who gets a notice: everyone for an all-lodge notice; for one lodge, people who subscribed there
 * or bought a plan there in the last 90 days. Promotions go only to people who said yes to offers.
 */
async function audience(n: { kind: string; lodge_id: string | null }): Promise<Sub[]> {
  return q<Sub>(
    `select s.id, s.endpoint, s.p256dh, s.auth from push_subscriptions s
      where ($1::uuid is null or s.lodge_id = $1
             or exists (select 1 from orders o where o.customer_id = s.customer_id and o.lodge_id = $1
                          and o.status = 'fulfilled' and not o.is_test and o.created_at > now() - interval '90 days'))
        and ($2 <> 'promo' or s.wants_promos)`, [n.lodge_id, n.kind]);
}

export async function audienceSize(kind: string, lodgeId: string | null): Promise<number> {
  return (await audience({ kind, lodge_id: lodgeId })).length;
}

type NoticeRow = {
  id: string; kind: NoticeKind; lodge_id: string | null; title: string; body: string; link_url: string | null;
  send_push: boolean; send_email: boolean; slug: string | null; lodge_name: string | null;
};
type EmailTo = { id: string; email: string };

/** Customers to email about a notice (confirmed addresses only): those who bought a plan (at that lodge, for a lodge notice) in the last 120 days. */
async function emailAudience(n: { kind: string; lodge_id: string | null }): Promise<EmailTo[]> {
  return q<EmailTo>(
    `select c.id, c.email from customers c
      where c.email is not null and c.email_verified_at is not null and c.email_alerts and ($2 <> 'promo' or c.email_promos)
        and exists (select 1 from orders o where o.customer_id = c.id and o.status = 'fulfilled' and not o.is_test
                      and o.created_at > now() - interval '120 days' and ($1::uuid is null or o.lodge_id = $1))`, [n.lodge_id, n.kind]);
}

export async function emailAudienceSize(kind: string, lodgeId: string | null): Promise<number> {
  return (await emailAudience({ kind, lodge_id: lodgeId })).length;
}

export type SendResult = { push: { sent: number; failed: number }; email: { sent: number; failed: number } };

/** Sends a notice to phones and/or by email if it is due and not sent yet. Safe to call twice: only one call claims it. */
export async function sendNotice(id: string): Promise<SendResult | null> {
  const n = await one<NoticeRow>(
    `with c as (update notices set push_sent_at = now()
                 where id = $1 and push_at is not null and push_at <= now() and push_sent_at is null and ended_at is null
             returning *)
     select c.id, c.kind, c.lodge_id, c.title, c.body, c.link_url, c.send_push, c.send_email, l.slug, l.name lodge_name
       from c left join lodges l on l.id = c.lodge_id`, [id]);
  if (!n) return null;
  const title = n.lodge_name && !n.title.toLowerCase().includes(n.lodge_name.toLowerCase()) ? `${n.lodge_name}: ${n.title}` : n.title;
  const url = n.link_url ?? (n.slug ? `/l/${n.slug}` : '/wifi');
  const push = n.send_push ? await sendToSubs(await audience(n), { title, body: n.body, url, tag: `notice-${n.id}` }) : { sent: 0, failed: 0 };
  const email = n.send_email && emailConfigured()
    ? await sendAlertEmails((await emailAudience(n)).map((c) => ({
        to: c.email, customerId: c.id, subject: title, heading: n.title, body: n.body || title,
        button: n.kind === 'promo' ? 'See the offer' : 'Open Cesspro WiFi', path: url, promo: n.kind === 'promo',
      })))
    : { sent: 0, failed: 0 };
  await q(`update notices set push_sent = $2, push_failed = $3, email_sent = $4, email_failed = $5,
                              email_sent_at = case when $6 then now() end where id = $1`,
    [n.id, push.sent, push.failed, email.sent, email.failed, n.send_email && emailConfigured()]);
  return { push, email };
}

type Setting = 'plan_reminders' | 'comeback_reminders';
export async function settingOn(key: Setting): Promise<boolean> {
  return (await one<{ value: string }>('select value from settings where key = $1', [key]))?.value !== 'off';
}

/**
 * The reminders, in order. Times are minutes from the moment the plan ends.
 * "ending" starts earlier for longer plans: 45 minutes for plans up to 6 hours, 3 hours up to 2 days, else 1 day.
 * The buy-again ones go only to people who left "offers and reminders" ticked.
 */
export const REMINDER_STAGES = [
  { stage: 'ending', from: null, to: 0, setting: 'plan_reminders', promo: false, label: 'Plan ending soon' },
  { stage: 'ended', from: 0, to: 1440, setting: 'plan_reminders', promo: false, label: 'Plan has ended' },
  { stage: 'again_2d', from: 2 * 1440, to: 3 * 1440, setting: 'comeback_reminders', promo: true, label: '2 days after it ended' },
  { stage: 'again_7d', from: 7 * 1440, to: 8 * 1440, setting: 'comeback_reminders', promo: true, label: '1 week after it ended' },
  { stage: 'again_14d', from: 14 * 1440, to: 15 * 1440, setting: 'comeback_reminders', promo: true, label: '2 weeks after it ended' },
] as const;

/** Data plans (CLEMENCE, 29 Dec): one alert when the data is nearly used up, one when it is finished. From the router's counts. */
export const DATA_REMINDER_STAGES = [
  { stage: 'data_low', label: 'Data nearly finished (10% left)' },
  { stage: 'data_out', label: 'Data finished' },
] as const;

const mb = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`);

function reminderText(stage: string, d: { plan_name: string; lodge_name: string; ends_at: Date; data_left?: string | null }): { title: string; body: string } {
  if (stage === 'data_low') return { title: `Your ${d.plan_name} data is almost finished`, body: `About ${mb(Number(d.data_left ?? 0))} left at ${d.lodge_name}. Top up now to stay online.` };
  if (stage === 'data_out') return { title: 'Your WiFi data is finished', body: `Your ${d.plan_name} data at ${d.lodge_name} is used up. Buy a new plan in under a minute.` };
  const at = new Date(d.ends_at).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', weekday: 'short', hour: 'numeric', minute: '2-digit' });
  switch (stage) {
    case 'ending': return { title: `Your ${d.plan_name} WiFi is running out`, body: `Your plan at ${d.lodge_name} may end around ${at}. Top up now to stay online.` };
    case 'ended': return { title: 'Your WiFi plan has ended', body: `Your ${d.plan_name} plan at ${d.lodge_name} has run out. Buy a new plan in under a minute.` };
    default: return { title: `Get back online at ${d.lodge_name}`, body: 'Fast Cesspro Networks WiFi is waiting. Pick a plan and you are online in under a minute.' };
  }
}

/**
 * Plan ending and buy-again reminders, at most one of each per order.
 * The plan's clock starts when the code is first used on the router, which this site only knows once router
 * sync (Plan A) runs; until then it counts from the time of purchase.
 * Only the customer's latest plan at a lodge counts: buying again stops the reminders for the old one.
 */
type Due = { order_id: string; customer_id: string; email: string | null; email_alerts: boolean; email_promos: boolean; plan_name: string; lodge_name: string;
  slug: string; ends_at: Date; stage: string; promo: boolean; data_left?: string | null };

export async function sendPlanReminders(): Promise<{ orders: number; sent: number; failed: number; emailed: number }> {
  const none = { orders: 0, sent: 0, failed: 0, emailed: 0 };
  if (!pushConfigured() && !emailConfigured()) return none;
  const on = { plan_reminders: await settingOn('plan_reminders'), comeback_reminders: await settingOn('comeback_reminders') };
  const stages = REMINDER_STAGES.filter((s) => on[s.setting]);
  if (!stages.length) return none;
  const due = await q<Due>(
    `with st(stage, from_min, to_min, promo) as (select * from jsonb_to_recordset($1::jsonb) as t(stage text, "from" int, "to" int, promo boolean)),
     x as (
       select o.id order_id, o.customer_id, case when cu.email_verified_at is not null then cu.email end email, cu.email_alerts, cu.email_promos, o.lodge_id, o.fulfilled_at, p.name plan_name, l.name lodge_name, l.slug,
              coalesce(case when c.last_synced_at is not null and c.time_left_seconds is not null
                            then c.last_synced_at + make_interval(secs => c.time_left_seconds) end,
                       coalesce(c.first_used_at, o.fulfilled_at) + make_interval(mins => p.duration_minutes)) ends_at,
              case when p.duration_minutes <= 360 then 45 when p.duration_minutes <= 2880 then 180 else 1440 end lead_min
         from orders o join plans p on p.id = o.plan_id join lodges l on l.id = o.lodge_id join codes c on c.id = o.code_id
         join customers cu on cu.id = o.customer_id
        where o.status = 'fulfilled' and not o.is_test and p.duration_minutes is not null and o.fulfilled_at > now() - interval '120 days'
          and c.state in ('sold', 'delivered')
          and (o.use_by is null or c.first_used_at is not null)
          and (exists (select 1 from push_subscriptions s where s.customer_id = o.customer_id)
               or ($2 and cu.email is not null and cu.email_verified_at is not null and cu.email_alerts))
          and not exists (select 1 from orders o2 where o2.customer_id = o.customer_id and o2.lodge_id = o.lodge_id
                            and o2.status = 'fulfilled' and not o2.is_test and o2.fulfilled_at > o.fulfilled_at
                            and o2.use_by is null)
          -- CessPoints vouchers: they do not stop a paid plan's reminders (above), and only a voucher's last day reminds
          and not exists (select 1 from orders o3 where o.use_by is not null and coalesce(o3.voucher_of, o3.id) = coalesce(o.voucher_of, o.id)
                            and o3.voucher_day > o.voucher_day))
     select x.order_id, x.customer_id, x.email, x.email_alerts, x.email_promos, x.plan_name, x.lodge_name, x.slug, x.ends_at, st.stage, st.promo
       from x join st on now() >= x.ends_at + make_interval(mins => coalesce(st.from_min, -x.lead_min))
                     and now() <  x.ends_at + make_interval(mins => st.to_min)
      where not exists (select 1 from plan_reminders r where r.order_id = x.order_id and r.stage = st.stage)
        and not (st.stage in ('ending', 'ended') and exists (select 1 from plan_reminders r where r.order_id = x.order_id and r.stage = 'data_out'))
      limit 500`, [JSON.stringify(stages), emailConfigured()]);
  // Data plans: the router's latest count says the data is nearly or fully used. Only fresh counts, only the latest plan.
  const dataDue = on.plan_reminders ? await q<Due>(
    `with x as (
       select o.id order_id, o.customer_id, case when cu.email_verified_at is not null then cu.email end email, cu.email_alerts, cu.email_promos,
              p.name plan_name, l.name lodge_name, l.slug, c.data_used_bytes used,
              c.data_used_bytes + c.data_left_bytes total
         from orders o join plans p on p.id = o.plan_id join lodges l on l.id = o.lodge_id join codes c on c.id = o.code_id
         join customers cu on cu.id = o.customer_id
        where o.status = 'fulfilled' and not o.is_test and o.fulfilled_at > now() - interval '120 days'
          and c.state in ('sold', 'delivered') and c.first_used_at is not null and c.data_used_bytes is not null
          and c.last_synced_at > now() - interval '2 hours' and (c.ends_at is null or c.ends_at > now())
          and c.data_left_bytes is not null  -- only plans the router really caps
          and (exists (select 1 from push_subscriptions s where s.customer_id = o.customer_id)
               or ($1 and cu.email is not null and cu.email_verified_at is not null and cu.email_alerts))
          and not exists (select 1 from orders o2 where o2.customer_id = o.customer_id and o2.lodge_id = o.lodge_id
                            and o2.status = 'fulfilled' and not o2.is_test and o2.fulfilled_at > o.fulfilled_at and o2.use_by is null)),
     y as (select x.*, greatest(0, total - used) data_left,
                  case when used >= total then 'data_out' when total - used <= total / 10 then 'data_low' end stage from x where total > 0)
     select order_id, customer_id, email, email_alerts, email_promos, plan_name, lodge_name, slug, now() ends_at, stage, false promo, data_left::text data_left
       from y where stage is not null
        and not exists (select 1 from plan_reminders r where r.order_id = y.order_id and r.stage = y.stage)
      limit 500`, [emailConfigured()]) : [];
  due.push(...dataDue);
  let sent = 0, failed = 0, orders = 0, emailed = 0;
  const mails: AlertEmail[] = [];
  const mailed: [string, string][] = [];
  for (const d of due) {
    const claimed = await one('insert into plan_reminders (order_id, stage, due_at) values ($1, $2, $3) on conflict do nothing returning order_id', [d.order_id, d.stage, d.ends_at]);
    if (!claimed) continue;
    orders++;
    const subs = await q<Sub>(`select id, endpoint, p256dh, auth from push_subscriptions where customer_id = $1 and (not $2 or wants_promos)`, [d.customer_id, d.promo]);
    const text = reminderText(d.stage, d);
    const r = await sendToSubs(subs, { ...text, url: `/l/${d.slug}`, tag: `plan-${d.order_id}` });
    if (d.email && d.email_alerts && (!d.promo || d.email_promos) && emailConfigured()) {
      mails.push({ to: d.email, customerId: d.customer_id, subject: text.title, heading: text.title, body: text.body,
        button: d.stage === 'ending' || d.stage === 'data_low' ? 'Top up now' : 'Buy a plan', path: `/l/${d.slug}`, promo: d.promo });
      mailed.push([d.order_id, d.stage]);
    }
    await q('update plan_reminders set sent = $3, failed = $4 where order_id = $1 and stage = $2', [d.order_id, d.stage, r.sent, r.failed]);
    sent += r.sent; failed += r.failed;
  }
  // One batch call for all the emails (Resend allows only a few requests a second).
  const e = await sendAlertEmails(mails);
  if (e.sent === mails.length && mails.length) {
    await q(`update plan_reminders r set emailed = 1 from jsonb_to_recordset($1::jsonb) as m(o uuid, s text) where r.order_id = m.o and r.stage = m.s`,
      [JSON.stringify(mailed.map(([o, st]) => ({ o, s: st })))]);
    emailed = e.sent;
  }
  return { orders, sent, failed, emailed };
}

/** Everything that is due: scheduled notice pushes, then plan reminders. Called by the cron route. */
export async function runDueNotifications() {
  const notices = await q<{ id: string }>(
    'select id from notices where push_at is not null and push_at <= now() and push_sent_at is null and ended_at is null order by push_at limit 20');
  let noticePushes = 0;
  for (const n of notices) if (await sendNotice(n.id)) noticePushes++;
  const reminders = await sendPlanReminders();
  return { noticePushes, reminders };
}
