import 'server-only';
import { one, q } from './db';
import { emailConfigured, sendStaffEmail } from './notify';
import { siteUrl } from './paystack';
import { redis } from './router-flags';

// Staff alerts (CLEMENCE, 27 Dec). The site checks things itself with plain code: no AI, no Muse credit.
// Every alert is saved in `alerts` (Admin > Alerts; Muse can read it), then emailed to the team members who switched
// alerts on (Admin > Team). Rules, so emails stay few and true:
//  - the same problem is not raised twice within its window (24 hours unless said otherwise);
//  - at night (10pm to 7am Lagos time) only urgent ones are emailed; the rest wait for the 7am summary;
//  - at most DAILY_CAP alert emails a day (Resend's free plan allows 100, shared with customer code emails);
//  - alert text never holds WiFi codes, passwords, phone numbers or customer emails.
// Design: docs/site-alerts.md.

export const DAILY_CAP = 20;
export const OFFLINE_MINUTES = 75; // routers fully report every 30 minutes: two missed reports plus a margin
const QUICK_CHECK_SECONDS = 300;

export type AlertKind = 'lead' | 'router_offline' | 'router_back' | 'refund_needed' | 'wrong_amount' | 'payments_stuck' | 'low_stock' | 'unpaid_code';
export type Audience = 'team' | 'security';
export type NewAlert = {
  kind: AlertKind; title: string; body: string; lodgeId?: string | null; link?: string | null;
  urgent?: boolean; dedupeKey?: string | null; dedupeHours?: number; audience?: Audience;
  /** Save it for the 7am summary instead of emailing now. */
  hold?: boolean;
};

/** Lagos time (UTC+1, no summer time). */
const lagosHour = (d = new Date()) => (d.getUTCHours() + 1) % 24;
export const isNight = (d = new Date()) => { const h = lagosHour(d); return h >= 22 || h < 7; };
export function lagosTime(d: Date | string | null): string {
  if (!d) return 'unknown';
  const t = new Date(new Date(d).getTime() + 3600_000);
  const h = t.getUTCHours(), m = String(t.getUTCMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${m}${h < 12 ? 'am' : 'pm'}`;
}

/** Where alert emails go: active team members (never agents) with the switch on, plus ADMIN_ALERT_EMAIL for team alerts. */
export async function alertRecipients(audience: Audience): Promise<string[]> {
  const col = audience === 'security' ? 'a.gets_security_alerts' : 'a.gets_alerts';
  const rows = await q<{ email: string | null }>(
    `select coalesce(c.email, a.email) email from admins a left join customers c on c.id = a.customer_id
      where a.active and a.role <> 'agent' and ${col}`);
  const list = rows.map((r) => (r.email ?? '').trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !e.endsWith('.invalid'));
  const extra = (process.env.ADMIN_ALERT_EMAIL ?? '').trim().toLowerCase();
  if (audience === 'team' && extra.includes('@')) list.push(extra);
  return [...new Set(list)];
}

const footer = '\n\nYou get this because alerts are on for you in Admin > Team.';
const emailText = (body: string, link?: string | null) => `${body}${link ? `\n\nOpen: ${siteUrl()}${link}` : ''}${footer}`;

/** Saves an alert and emails it if the rules allow. Never throws: an alert must not break a sale or a report. */
export async function raiseAlert(a: NewAlert): Promise<string | null> {
  try {
    const audience = a.audience ?? 'team';
    if (a.dedupeKey) {
      const dup = await one<{ id: string }>(
        `select id from alerts where dedupe_key = $1 and created_at > now() - make_interval(hours => $2) limit 1`,
        [a.dedupeKey, a.dedupeHours ?? 24]);
      if (dup) return null;
    }
    const row = await one<{ id: string }>(
      `insert into alerts (kind, lodge_id, title, body, link, urgent, dedupe_key, audience) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
      [a.kind, a.lodgeId ?? null, a.title.slice(0, 200), a.body.slice(0, 2000), a.link ?? null, a.urgent ?? false, a.dedupeKey ?? null, audience]);
    console.warn(`[alert] ${a.title}`);
    if (!row) return null;
    if (a.hold || (isNight() && !a.urgent)) return row.id; // stays 'waiting' for the 7am summary
    const to = await alertRecipients(audience);
    if (!to.length || !emailConfigured()) { await setStatus(row.id, 'none'); return row.id; }
    const sent = await one<{ n: number }>(
      `select count(*)::int n from alerts where emailed_at >= date_trunc('day', now(), 'UTC') and email_status = 'sent'`);
    if ((sent?.n ?? 0) >= DAILY_CAP) { await setStatus(row.id, 'capped'); return row.id; }
    const r = await sendStaffEmail(to, a.title, emailText(a.body, a.link));
    await setStatus(row.id, r.ok ? 'sent' : 'failed');
    if (!r.ok) console.error('[alert] email failed', r.error);
    return row.id;
  } catch (e) {
    console.error('[alert] could not raise', a.kind, e);
    return null;
  }
}
const setStatus = (id: string, s: string) =>
  q(`update alerts set email_status = $2, emailed_at = case when $2 = 'sent' then now() else emailed_at end where id = $1`, [id, s]);

// ---------------------------------------------------------------- routers

const SEEN = 'al:seen'; // Upstash hash: router id -> unix seconds of its last report, or "x" once checked as quiet
const TICK = 'al:tick';

/** After each router report (the database is awake then): note the time, and say so once if it had gone quiet. */
export async function noteRouterReport(routerId: string) {
  await redis(['HSET', SEEN, routerId, Math.floor(Date.now() / 1000)]);
  const back = await one<{ lodge_id: string; lodge: string }>(
    `update routers r set offline_alerted_at = null from lodges l
      where l.id = r.lodge_id and r.id = $1 and r.offline_alerted_at is not null
      returning l.id lodge_id, l.name lodge`, [routerId]);
  if (!back) return;
  await raiseAlert({ kind: 'router_back', lodgeId: back.lodge_id, title: `${back.lodge} router is back`,
    body: `${back.lodge} is reporting again.`, link: '/admin/routers' });
}

/**
 * Called from the routers' and the worker's frequent checks, which never touch the database. At most every 5 minutes
 * it reads the last-report times from Upstash, and only wakes the database when a router has been quiet too long.
 */
export async function quickRouterCheck() {
  if ((await redis(['SET', TICK, '1', 'EX', QUICK_CHECK_SECONDS, 'NX'])) !== 'OK') return;
  const flat = await redis(['HGETALL', SEEN]);
  if (!Array.isArray(flat)) return;
  const cutoff = Date.now() / 1000 - OFFLINE_MINUTES * 60;
  const quiet: string[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const t = Number(flat[i + 1]);
    if (Number.isFinite(t) && t < cutoff && /^[0-9a-f-]{36}$/.test(String(flat[i]))) quiet.push(String(flat[i]));
  }
  if (!quiet.length) return;
  await checkQuietRouters(quiet);
  for (const id of quiet) await redis(['HSET', SEEN, id, 'x']); // checked: the next report puts a time back
}

/** Raises "not reporting" once for each router on the panel that has been quiet too long. No ids = every router. */
export async function checkQuietRouters(ids?: string[], hold = false) {
  const rows = await q<{ lodge_id: string; lodge: string; last_seen_at: Date }>(
    `update routers r set offline_alerted_at = now() from lodges l
      where l.id = r.lodge_id and l.active and r.agent_token_hash is not null and r.offline_alerted_at is null
        and r.last_seen_at is not null and r.last_seen_at < now() - make_interval(mins => $1)
        and ($2::uuid[] is null or r.id = any($2::uuid[]))
      returning l.id lodge_id, l.name lodge, r.last_seen_at`, [OFFLINE_MINUTES, ids ?? null]);
  for (const r of rows) {
    await raiseAlert({ kind: 'router_offline', lodgeId: r.lodge_id, title: `${r.lodge} router not reporting`, hold,
      body: `${r.lodge} has not reported since ${lagosTime(r.last_seen_at)}.\nThis usually means no power or no internet at the lodge.`,
      link: '/admin/routers' });
  }
  return rows.length;
}

// ---------------------------------------------------------------- payments

/** Many checkouts at one lodge in the last hour, none paid: payment is probably blocked there. One cancel is normal. */
export async function checkStuckPayments(lodgeId: string) {
  const s = await one<{ lodge: string; unfinished: number; paid: number }>(
    `select l.name lodge,
            count(*) filter (where o.status in ('pending', 'abandoned') and o.created_at < now() - interval '10 minutes'
                               and coalesce(o.note, '') <> 'out of stock at checkout')::int unfinished,
            count(*) filter (where o.status = 'fulfilled')::int paid
       from lodges l left join orders o on o.lodge_id = l.id and not o.is_test and o.created_at > now() - interval '70 minutes'
      where l.id = $1 group by l.name`, [lodgeId]);
  if (!s || s.unfinished < 5 || s.paid > 0) return;
  await raiseAlert({ kind: 'payments_stuck', lodgeId, urgent: true, dedupeKey: `stuck:${lodgeId}`, dedupeHours: 6,
    title: `Payments not going through at ${s.lodge}`,
    body: `${s.unfinished} people started paying at ${s.lodge} in the last hour. None finished.\nPayment may be blocked on the lodge WiFi.`,
    link: '/admin/sales' });
}

// ---------------------------------------------------------------- 7am summary

/** The 7am summary: last 24 hours, anything still wrong, and every alert that waited overnight. */
export async function sendMorningSummary(): Promise<{ sent: boolean; waiting: number }> {
  await checkQuietRouters(undefined, true); // catches a router missed by the quick check
  const stats = await one<{ sales: number; naira: number; leads: number; to_check: number }>(
    `select (select count(*)::int from orders where status = 'fulfilled' and not is_test and paid_at > now() - interval '24 hours') sales,
            (select coalesce(sum(amount_kobo), 0)::bigint / 100 from orders where status = 'fulfilled' and not is_test and paid_at > now() - interval '24 hours') naira,
            (select count(*)::int from service_leads where created_at > now() - interval '24 hours') leads,
            (select count(*)::int from found_leads where status = 'to_check') to_check`);
  const quiet = await q<{ lodge: string; last_seen_at: Date }>(
    `select l.name lodge, r.last_seen_at from routers r join lodges l on l.id = r.lodge_id
      where l.active and r.offline_alerted_at is not null order by l.name`);
  const low = await q<{ lodge: string; plan: string; left: number }>(
    `select lodge_name lodge, plan_name plan, available::int "left" from plan_stock
      where active and available::int <= low_stock_threshold and available::int + sold::int > 0
        and lodge_id in (select id from lodges where active) order by lodge_name, plan_name limit 15`);

  let total = 0;
  for (const audience of ['team', 'security'] as const) {
    const waiting = await q<{ id: string; title: string; created_at: Date }>(
      `select id, title, created_at from alerts where audience = $1 and email_status in ('waiting', 'capped')
        and created_at > now() - interval '3 days' order by created_at`, [audience]);
    total += waiting.length;
    const to = await alertRecipients(audience);
    if (!to.length || !emailConfigured()) continue;
    if (audience === 'security' && !waiting.length) continue;
    const lines: string[] = [];
    if (audience === 'team') {
      lines.push(`Last 24 hours: ${stats?.sales ?? 0} plans sold (₦${Number(stats?.naira ?? 0).toLocaleString('en-NG')}), ${stats?.leads ?? 0} new leads.`);
      if (stats?.to_check) lines.push(`Found online: ${stats.to_check} lead${stats.to_check === 1 ? '' : 's'} waiting to be checked (Services > Found online).`);
      lines.push(quiet.length ? `Not reporting now: ${quiet.map((r) => `${r.lodge} (since ${lagosTime(r.last_seen_at)})`).join(', ')}.` : 'All routers reporting.');
      if (low.length) lines.push(`Codes running low: ${low.map((s) => `${s.lodge} ${s.plan} (${s.left})`).join(', ')}.`);
    }
    if (waiting.length) lines.push(...(lines.length ? [''] : []), 'Not emailed yet:', ...waiting.slice(0, 30).map((w) => `- ${lagosTime(w.created_at)} ${w.title}`));
    const subject = audience === 'team' ? 'Cesspro morning summary' : 'Cesspro security alerts overnight';
    const r = await sendStaffEmail(to, subject, emailText(lines.join('\n'), '/admin/alerts'));
    if (r.ok && waiting.length) await q(`update alerts set email_status = 'summary', emailed_at = now() where id = any($1::uuid[])`, [waiting.map((w) => w.id)]);
  }
  return { sent: true, waiting: total };
}
