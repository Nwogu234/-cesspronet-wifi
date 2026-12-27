import 'server-only';
import crypto from 'node:crypto';
import { one, q } from './db';

/** Commission rules, approved by Clemence on 24 Dec 2026. Rates are kept on each commission, so changing them later does not change old ones. */
export const LABOUR_RATE_BP = 1000;   // 10% of the labour fee
export const SOLAR_RATE_BP = 300;     // 3% of the whole solar job
export const WAIT_DAYS = 14;          // days after full payment before a commission can be approved
export const LEAD_DAYS = 90;          // a lead belongs to the first ambassador who sent it, for 90 days
export const REF_COOKIE = 'cw_ref';

export const pct = (bp: number) => `${bp / 100}%`;

export type Ambassador = {
  id: string; customer_id: string; code: string; status: 'active' | 'paused';
  bank_name: string | null; account_number: string | null; account_name: string | null; created_at: Date;
};

export const ambassadorFor = (customerId: string) => one<Ambassador>('select * from ambassadors where customer_id = $1', [customerId]);

export const cleanCode = (raw: string | null | undefined) => (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);

/** Find an active ambassador by code. */
export const activeByCode = (code: string) =>
  code.length >= 4 ? one<{ id: string; customer_id: string }>(`select id, customer_id from ambassadors where code = $1 and status = 'active'`, [code]) : Promise.resolve(null);

/** Where ambassador links send people on WhatsApp: SALES_WHATSAPP, else SUPPORT_WHATSAPP, else the first support phone. */
export function salesWhatsApp(): string {
  const set = (process.env.SALES_WHATSAPP || process.env.SUPPORT_WHATSAPP || '').replace(/\D/g, '');
  if (set) return set;
  const first = (process.env.SUPPORT_PHONES ?? '07052313456').split(',')[0].replace(/\D/g, '');
  return first.startsWith('0') && first.length === 11 ? '234' + first.slice(1) : first;
}

/** The message a customer sends from an ambassador's link. The code in it is how staff know who sent them. */
export const whatsAppMessage = (code: string | null) =>
  `Hi Cesspro Networks, I'd like to ask about one of your services.${code ? ` Ambassador code: ${code}` : ''}`;

/** Count one opening of an ambassador's link, if the code is an active ambassador. */
export async function countClick(code: string): Promise<boolean> {
  const a = await activeByCode(code);
  if (!a) return false;
  await q(`insert into ambassador_click_days (ambassador_id, day, clicks) values ($1, (now() at time zone 'Africa/Lagos')::date, 1)
           on conflict (ambassador_id, day) do update set clicks = ambassador_click_days.clicks + 1`, [a.id]);
  return true;
}

/** Link openings in the last 30 days. */
export async function clicksFor(ambassadorId: string): Promise<number> {
  const r = await one<{ n: number }>(`select coalesce(sum(clicks), 0)::int n from ambassador_click_days where ambassador_id = $1 and day > current_date - 30`, [ambassadorId]);
  return r?.n ?? 0;
}

/** A short code from the person's first name plus digits, e.g. CHIOMA27. Never reused. */
export async function join(customerId: string, fullName: string): Promise<Ambassador> {
  const existing = await ambassadorFor(customerId);
  if (existing) return existing;
  const base = cleanCode(fullName.split(/\s+/)[0]).replace(/[0-9]/g, '').slice(0, 8) || 'CESS';
  for (let i = 0; i < 20; i++) {
    const code = (base.length >= 2 ? base : 'CESS') + crypto.randomInt(10, i < 10 ? 100 : 10000);
    const a = await one<Ambassador>(
      `insert into ambassadors (customer_id, code) values ($1, $2) on conflict do nothing returning *`, [customerId, code]);
    if (a) return a;
    const mine = await ambassadorFor(customerId);
    if (mine) return mine;
  }
  throw new Error('could not make an ambassador code');
}

/**
 * Which ambassador a new quote request belongs to. Nobody gets their own lead, and a business that asked
 * in the last 90 days stays with whoever sent it first (or with nobody, if it came in on its own).
 */
export async function ambassadorForLead(code: string, phone: string, email: string | null): Promise<string | null> {
  const a = await activeByCode(cleanCode(code));
  if (!a) return null;
  const self = await one<{ n: number }>(
    `select count(*)::int n from customers where id = $1 and (phone = $2 or ($3::text is not null and lower(email) = lower($3)))`, [a.customer_id, phone, email]);
  if ((self?.n ?? 0) > 0) return null;
  const earlier = await one<{ ambassador_id: string | null }>(
    `select ambassador_id from service_leads where phone = $1 and created_at > now() - make_interval(days => $2) order by created_at limit 1`, [phone, LEAD_DAYS]);
  if (earlier && earlier.ambassador_id !== a.id) return null;
  return a.id;
}

/**
 * Staff typing the code from a WhatsApp chat. Returns the ambassador's id, or why it cannot be used.
 * The code must be an active ambassador's, and not their own number or email.
 */
export async function ambassadorForStaff(raw: string, phone: string, email: string | null): Promise<{ id: string } | { error: string }> {
  const code = cleanCode(raw);
  const a = await activeByCode(code);
  if (!a) return { error: `No active ambassador has the code "${code || raw}".` };
  const self = await one<{ n: number }>(
    `select count(*)::int n from customers where id = $1 and (phone = $2 or ($3::text is not null and lower(email) = lower($3)))`, [a.customer_id, phone, email]);
  if ((self?.n ?? 0) > 0) return { error: 'That code belongs to this same person. Ambassadors earn nothing on their own jobs.' };
  return { id: a.id };
}

/** How a job's commission is worked out: solar jobs earn on the whole job, everything else on labour. */
export function commissionRule(job: { service: string | null; quote_kobo: number | null; labour_kobo: number | null }) {
  const solar = /solar/i.test(job.service ?? '');
  if (solar) return { rule: 'solar' as const, basis: job.quote_kobo ?? 0, rate: SOLAR_RATE_BP };
  return { rule: 'labour' as const, basis: job.labour_kobo ?? 0, rate: LABOUR_RATE_BP };
}
export const commissionAmount = (basis: number, rateBp: number) => Math.floor((basis * rateBp) / 10000);

/**
 * After a job is saved: when it is done, paid in full and came from an ambassador's lead, make (or update, while
 * still waiting) its commission. A job that is no longer done and paid cancels a waiting one.
 */
export async function syncCommission(jobId: string) {
  const j = await one<{ id: string; status: string; service: string | null; quote_kobo: string | null; paid_kobo: string; labour_kobo: string | null; ambassador_id: string | null }>(
    `select j.id, j.status, j.service, j.quote_kobo, j.paid_kobo, j.labour_kobo, l.ambassador_id
       from service_jobs j left join service_leads l on l.id = j.lead_id where j.id = $1`, [jobId]);
  if (!j) return;
  const quote = j.quote_kobo == null ? null : Number(j.quote_kobo);
  const ready = j.ambassador_id && j.status === 'done' && quote != null && quote > 0 && Number(j.paid_kobo) >= quote;
  if (!ready) {
    await q(`update commissions set status = 'cancelled', note = coalesce(note || ' | ', '') || 'job no longer done and paid', updated_at = now()
              where job_id = $1 and status = 'waiting'`, [jobId]);
    return;
  }
  const r = commissionRule({ service: j.service, quote_kobo: quote, labour_kobo: j.labour_kobo == null ? null : Number(j.labour_kobo) });
  const amount = commissionAmount(r.basis, r.rate);
  await q(
    `insert into commissions (ambassador_id, job_id, rule, basis_kobo, rate_bp, amount_kobo, payable_from)
     values ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7))
     on conflict (job_id) do update set ambassador_id = excluded.ambassador_id, rule = excluded.rule, basis_kobo = excluded.basis_kobo,
            rate_bp = excluded.rate_bp, amount_kobo = excluded.amount_kobo,
            status = 'waiting', payable_from = case when commissions.status = 'cancelled' then excluded.payable_from else commissions.payable_from end,
            updated_at = now()
      where commissions.status in ('waiting', 'cancelled')`,
    [j.ambassador_id, j.id, r.rule, r.basis, r.rate, amount, WAIT_DAYS]);
}

export type AmbassadorLead = { created_at: Date; first_name: string; organisation: string | null; services: string[]; status: string; commission_kobo: string | null; commission_status: string | null };

/** What an ambassador sees of their leads: first name, business, service and progress. No phone numbers. */
export const leadsFor = (ambassadorId: string) => q<AmbassadorLead>(
  `select l.created_at, split_part(l.name, ' ', 1) first_name, l.organisation, l.services, l.status,
          c.amount_kobo commission_kobo, c.status commission_status
     from service_leads l
     left join service_jobs j on j.lead_id = l.id
     left join commissions c on c.job_id = j.id and c.status <> 'cancelled'
    where l.ambassador_id = $1 order by l.created_at desc limit 100`, [ambassadorId]);

export async function totalsFor(ambassadorId: string) {
  const t = await one<{ waiting: string | null; approved: string | null; paid: string | null }>(
    `select sum(amount_kobo) filter (where status = 'waiting') waiting, sum(amount_kobo) filter (where status = 'approved') approved,
            sum(amount_kobo) filter (where status = 'paid') paid from commissions where ambassador_id = $1`, [ambassadorId]);
  return { waiting: Number(t?.waiting ?? 0), approved: Number(t?.approved ?? 0), paid: Number(t?.paid ?? 0) };
}
