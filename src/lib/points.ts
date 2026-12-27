import 'server-only';
import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { LODGE_ON_PANEL } from './on-panel';
import { flagCommands } from './router-flags';

/** CessPoints rules, approved by Clemence on 24 Dec 2026. */
// 1 point per N10 of plan price (the service fee earns nothing).
export const POINTS_DAYS = 90;            // each lot of points lasts 90 days

/** Points a plan price earns. Prices are in kobo: N10 = 1,000 kobo. */
export const pointsFor = (planPriceKobo: number) => Math.max(0, Math.floor(planPriceKobo / 1000));

export type Balance = { points: number; next_expiry: Date | null; next_expiry_points: number };

export async function balance(customerId: string, isTest = false): Promise<Balance> {
  const live = `from point_lots where customer_id = $1 and is_test = $2 and remaining > 0 and expires_at > now()`;
  const [b, next] = await Promise.all([
    one<{ points: string | null }>(`select sum(remaining) points ${live}`, [customerId, isTest]),
    one<{ expires_at: Date; remaining: number }>(`select expires_at, remaining ${live} order by expires_at limit 1`, [customerId, isTest]),
  ]);
  return { points: Number(b?.points ?? 0), next_expiry: next?.expires_at ?? null, next_expiry_points: next?.remaining ?? 0 };
}

/**
 * Give the points for a paid order. Safe to call any number of times: one lot per order.
 * Orders paid with points earn nothing.
 */
export async function awardOrder(orderId: string): Promise<number> {
  const r = await one<{ points: number }>(
    `insert into point_lots (customer_id, is_test, source, order_id, points, remaining, expires_at)
     select o.customer_id, o.is_test, 'order', o.id, (o.amount_kobo - o.fee_kobo) / 1000, (o.amount_kobo - o.fee_kobo) / 1000,
            now() + make_interval(days => $2)
       from orders o
      where o.id = $1 and o.status = 'fulfilled' and o.points_spent = 0 and (o.amount_kobo - o.fee_kobo) >= 1000
     on conflict (order_id) do nothing
     returning points`, [orderId, POINTS_DAYS]);
  return r?.points ?? 0;
}

/** Points the given order earned, if any. */
export async function pointsForOrder(orderId: string): Promise<number> {
  return (await one<{ points: number }>('select points from point_lots where order_id = $1', [orderId]))?.points ?? 0;
}

/** Take points from the lots that run out first. Throws 'not_enough' if the balance is short. Locks the lots. */
async function takePoints(c: PoolClient, customerId: string, isTest: boolean, points: number) {
  const lots = (await c.query<{ id: string; remaining: number }>(
    `select id, remaining from point_lots
      where customer_id = $1 and is_test = $2 and remaining > 0 and expires_at > now()
      order by expires_at, created_at, id for update`, [customerId, isTest])).rows;
  let need = points;
  for (const l of lots) {
    if (need <= 0) break;
    const take = Math.min(l.remaining, need);
    await c.query('update point_lots set remaining = remaining - $2 where id = $1', [l.id, take]);
    need -= take;
  }
  if (need > 0) throw new Error('not_enough');
}

export type Reward = { plan_id: string; lodge_id: string; lodge_name: string; lodge_slug: string; plan_name: string; duration_label: string; points_cost: number; available: number };

/** Plans that can be taken with points, with how many codes are left. Real or test stock to match the mode. */
export const rewards = (isTest = false) => q<Reward>(
  `select p.id plan_id, p.lodge_id, l.name lodge_name, l.slug lodge_slug, p.name plan_name, p.duration_label, p.points_cost,
          case when ${LODGE_ON_PANEL} then (select count(*)::int from codes c where c.plan_id = p.id and c.is_test = $1
              and (c.state = 'unused' or (c.state = 'held' and c.held_until < now()))) else 0 end available
     from plans p join lodges l on l.id = p.lodge_id
    where p.active and l.active and p.points_cost is not null
    order by l.name, p.points_cost`, [isTest]);

/** CessPoints voucher rules (CLEMENCE, 27 Dec 2026). Change here only. */
export const VOUCHER_MAX_DAYS = 3;   // most days in one voucher
export const VOUCHER_USE_DAYS = 30;  // a voucher must be started within this many days, or it stops working

/**
 * Free days a buyer can add to the plan they are buying at this lodge: the lodge's points plan (the Day plan),
 * limited by points held, codes left and the cap. Null means: do not offer it.
 */
/** The student's main lodge: the one staff set, else the first lodge where they bought a plan. Points are only used there. */
export async function mainLodge(customerId: string, isTest = false): Promise<{ id: string; name: string; slug: string; set_by_staff: boolean } | null> {
  return one(
    `select l.id, l.name, l.slug, (c.main_lodge_id is not null) set_by_staff
       from customers c
       join lodges l on l.id = coalesce(c.main_lodge_id,
         (select o.lodge_id from orders o where o.customer_id = c.id and o.status = 'fulfilled' and o.amount_kobo > 0
             and o.use_by is null and o.is_test = $2 order by o.created_at limit 1))
      where c.id = $1`, [customerId, isTest]);
}

export async function voucherOffer(customerId: string, lodgeId: string, isTest = false): Promise<(Reward & { max_days: number }) | null> {
  // Points are only for the main lodge; before a first plan there are no points to use anyway.
  if ((await mainLodge(customerId, isTest))?.id !== lodgeId) return null;
  const r = (await rewards(isTest)).find((x) => x.lodge_id === lodgeId);
  if (!r) return null;
  const [multi, pts] = await Promise.all([multiDayStock(lodgeId, isTest), balance(customerId, isTest)]);
  let max = 0;
  for (let n = 1; n <= Math.min(VOUCHER_MAX_DAYS, Math.floor(pts.points / r.points_cost)); n++) {
    if ((n > 1 && multi.has(n)) || r.available >= n) max = n;
  }
  return max > 0 ? { ...r, max_days: max } : null;
}

/** The lodge's free plans of 2 or more days that have a code to give now: days -> plan id. */
async function multiDayStock(lodgeId: string, isTest: boolean): Promise<Map<number, string>> {
  const rows = await q<{ days: number; plan_id: string }>(
    `select p.voucher_days days, p.id plan_id from plans p join lodges l on l.id = p.lodge_id
      where p.lodge_id = $1 and p.voucher_days is not null and ${LODGE_ON_PANEL}
        and exists (select 1 from codes c where c.plan_id = p.id and c.is_test = $2
                     and (c.state = 'unused' or (c.state = 'held' and c.held_until < now())))`, [lodgeId, isTest]);
  return new Map(rows.map((r) => [Number(r.days), r.plan_id]));
}

/**
 * At checkout: make the voucher's day orders (amount 0, paid with points, pending) linked to the paid order, and hold
 * a Day code for each for as long as the paid order's code is held. No points move yet. Returns the days added.
 */
export async function attachVoucher(paidOrderId: string, days: number, holdMinutes: number): Promise<number> {
  const paid = await one<{ customer_id: string; lodge_id: string; is_test: boolean }>('select customer_id, lodge_id, is_test from orders where id = $1', [paidOrderId]);
  if (!paid) return 0;
  const offer = await voucherOffer(paid.customer_id, paid.lodge_id, paid.is_test);
  const n = Math.min(Math.floor(days), offer?.max_days ?? 0);
  if (!offer || n < 1) return 0;
  const newRef = () => `CP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  // 2 or 3 days: one code for all of them when the lodge has that free plan's codes, else one Day code per day.
  const multi = n > 1 ? (await multiDayStock(paid.lodge_id, paid.is_test)).get(n) : undefined;
  if (multi) {
    const single = await tx(async (c) => {
      const o = (await c.query<{ id: string }>(
        `insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo, fee_kobo, points_spent, is_test, note, voucher_day, free_with)
         values ($1,$2,$3,$4,0,0,$5,$6,$7,1,$8) returning id`,
        [newRef(), paid.customer_id, paid.lodge_id, multi, offer.points_cost * n, paid.is_test, `CessPoints voucher, ${n} days, one code`, paidOrderId])).rows[0];
      if (!(await c.query<{ hold_code: string | null }>('select hold_code($1, $2)', [o.id, holdMinutes])).rows[0]?.hold_code) throw new Error('sold_out');
      return n;
    }).catch((e) => { if ((e as Error).message === 'sold_out') return 0; throw e; });
    if (single) return single;
  }
  return tx(async (c) => {
    let head: string | null = null;
    for (let d = 1; d <= n; d++) {
      const reference = newRef();
      const o: { id: string } = (await c.query<{ id: string }>(
        `insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo, fee_kobo, points_spent, is_test, note, voucher_of, voucher_day, free_with)
         values ($1,$2,$3,$4,0,0,$5,$6,$7,$8,$9,$10) returning id`,
        [reference, paid.customer_id, paid.lodge_id, offer.plan_id, offer.points_cost, paid.is_test, `CessPoints voucher, day ${d} of ${n}`, head, d, paidOrderId])).rows[0];
      const held = (await c.query<{ hold_code: string | null }>('select hold_code($1, $2)', [o.id, holdMinutes])).rows[0];
      if (!held?.hold_code) throw new Error('sold_out');
      head ??= o.id;
    }
    return n;
  }).catch((e) => { if ((e as Error).message === 'sold_out') return 0; throw e; });
}

/**
 * After the paid order is fulfilled: take the points and hand out the voucher's codes, all in one transaction, with a
 * start-by date 30 days on. Safe to run any number of times and from two requests at once. If the points are no longer
 * there (spent or run out) or the codes are gone, the voucher is dropped and nothing is taken.
 * Returns the voucher's day orders handed out by this call.
 */
export async function settleVoucher(paidOrderId: string): Promise<{ orderId: string; codeId: string }[]> {
  try {
    return await tx(async (c) => {
      const paid = (await c.query<{ status: string; customer_id: string }>('select status, customer_id from orders where id = $1', [paidOrderId])).rows[0];
      if (paid?.status !== 'fulfilled') return [];
      await c.query('select id from customers where id = $1 for update', [paid.customer_id]);
      const days = (await c.query<{ id: string; reference: string; customer_id: string; is_test: boolean; points_spent: number }>(
        `select id, reference, customer_id, is_test, points_spent from orders
          where free_with = $1 and status in ('pending','abandoned') order by voucher_day for update`, [paidOrderId])).rows;
      if (!days.length) return [];
      await takePoints(c, paid.customer_id, days[0].is_test, days.reduce((t, d) => t + d.points_spent, 0));
      const out: { orderId: string; codeId: string }[] = [];
      for (const d of days) {
        await c.query(`update orders set status = 'pending', use_by = now() + make_interval(days => $2) where id = $1`, [d.id, VOUCHER_USE_DAYS]);
        const r = (await c.query<{ status: string; code_id: string | null }>(
          'select status, code_id from fulfil_order($1, 0, $2)', [d.reference, JSON.stringify({ points: d.points_spent, with_order: paidOrderId })])).rows[0];
        if (r?.status !== 'fulfilled' || !r.code_id) throw new Error('sold_out');
        await c.query(`insert into point_spends (customer_id, is_test, kind, points, order_id) values ($1,$2,'reward',$3,$4)`,
          [d.customer_id, d.is_test, d.points_spent, d.id]);
        out.push({ orderId: d.id, codeId: r.code_id });
      }
      return out;
    });
  } catch (e) {
    const m = (e as Error).message;
    if (m !== 'not_enough' && m !== 'sold_out') throw e;
    // Nothing was taken (the transaction rolled back). Drop the voucher and free its codes.
    const left = await q<{ id: string }>(`select id from orders where free_with = $1 and status in ('pending','abandoned')`, [paidOrderId]);
    for (const l of left) {
      await q('select release_hold($1)', [l.id]);
      await q(`update orders set status = 'abandoned', note = note || $2 where id = $1`, [l.id, m === 'not_enough' ? ' | not enough points when paid' : ' | no code left when paid']);
    }
    return [];
  }
}

/** The voucher made with a paid order, if any: its first day's order id. */
export const voucherWith = async (paidOrderId: string) =>
  (await one<{ id: string }>(`select id from orders where free_with = $1 and voucher_day = 1 and status = 'fulfilled'`, [paidOrderId]))?.id ?? null;

export type VoucherDay = { order_id: string; reference: string; covers: number; code: string | null; code_password: string | null; first_used_at: Date | null; ends_at: Date | null; disabled: boolean };
export type Voucher = { id: string; reference: string; lodge_name: string; lodge_slug: string; plan_name: string; created_at: Date; use_by: Date | null;
  points: number; total: number; days: VoucherDay[]; state: 'unused' | 'running' | 'finished' | 'expired' };

/** A customer's CessPoints vouchers, newest first, each with its day codes in the order to use them. */
export async function vouchers(customerId: string, isTest = false, onlyId?: string): Promise<Voucher[]> {
  const rows = await q<VoucherDay & { head: string; lodge_name: string; lodge_slug: string; plan_name: string; created_at: Date; use_by: Date | null; points_spent: number; voucher_of: string | null }>(
    `select coalesce(o.voucher_of, o.id) head, o.id order_id, o.reference, o.voucher_of, coalesce(p.voucher_days, 1)::int covers, o.created_at, o.use_by, o.points_spent,
            l.name lodge_name, l.slug lodge_slug, p.name plan_name, c.code, c.password code_password, c.first_used_at, c.ends_at,
            coalesce(c.state = 'revoked', false) disabled
       from orders o join lodges l on l.id = o.lodge_id join plans p on p.id = o.plan_id left join codes c on c.id = o.code_id
      where o.customer_id = $1 and o.is_test = $2 and o.status = 'fulfilled' and o.use_by is not null
        and ($3::uuid is null or coalesce(o.voucher_of, o.id) = $3)
      order by coalesce(o.voucher_of, o.id), o.voucher_day, o.id`, [customerId, isTest, onlyId ?? null]);
  const by = new Map<string, Voucher>();
  for (const r of rows) {
    let v = by.get(r.head);
    if (!v) {
      v = { id: r.head, reference: r.reference, lodge_name: r.lodge_name, lodge_slug: r.lodge_slug, plan_name: r.plan_name, created_at: r.created_at,
        use_by: r.use_by, points: 0, total: 0, days: [], state: 'unused' };
      by.set(r.head, v);
    }
    v.points += r.points_spent;
    v.total += r.covers;
    v.days.push({ order_id: r.order_id, reference: r.reference, covers: r.covers, code: r.code, code_password: r.code_password, first_used_at: r.first_used_at, ends_at: r.ends_at, disabled: r.disabled });
  }
  const now = Date.now();
  for (const v of by.values()) {
    const started = v.days.some((d) => d.first_used_at);
    const last = v.days[v.days.length - 1];
    if (!started) v.state = v.use_by && new Date(v.use_by).getTime() < now ? 'expired' : 'unused';
    else v.state = last.ends_at && new Date(last.ends_at).getTime() < now ? 'finished' : 'running';
  }
  return [...by.values()].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

/**
 * Vouchers never started by their use-by date stop working: each unused day code is switched off on its lodge's
 * router (queued; the router runs it at its next check-in) and marked cancelled here. Only lodges whose router reported
 * in the last hour are checked, and a code the router shows as used or online now is left alone. Returns how many codes were switched off.
 */
export async function expireVouchers(): Promise<number> {
  const due = await q<{ code_id: string; code: string; router_id: string; hash: string }>(
    `select c.id code_id, c.code, r.id router_id, r.agent_token_hash hash
       from orders o join codes c on c.id = o.code_id
       join routers r on r.lodge_id = o.lodge_id and r.agent_token_hash is not null
      where o.status = 'fulfilled' and o.use_by < now() and c.state in ('sold', 'delivered') and c.first_used_at is null
        -- only on what the router said in the last hour: a quiet router may not have reported a guest who just started
        and r.last_seen_at > now() - interval '60 minutes'
        -- a voucher with any of its codes online now counts as started
        and not exists (select 1 from orders o4 join codes c4 on c4.id = o4.code_id join router_sessions rs on rs.router_id = r.id and rs.user_name = c4.code
                         where coalesce(o4.voucher_of, o4.id) = coalesce(o.voucher_of, o.id))
        and not exists (select 1 from router_users u where u.router_id = r.id and u.name = c.code and (u.activated_at is not null or u.bytes_in + u.bytes_out > 0))
        -- a voucher counts as started once any of its days is used
        and not exists (select 1 from orders o2 join codes c2 on c2.id = o2.code_id
                         where coalesce(o2.voucher_of, o2.id) = coalesce(o.voucher_of, o.id) and c2.first_used_at is not null)
      limit 200`);
  let n = 0;
  for (const d of due) {
    const done = await tx(async (c) => {
      const u = await c.query(`update codes set state = 'revoked' where id = $1 and state in ('sold', 'delivered') and first_used_at is null returning id`, [d.code_id]);
      if (!u.rowCount) return false;
      await c.query(`insert into router_commands (router_id, kind, payload, requested_by) values ($1, 'disable_user', $2::jsonb, null)`,
        [d.router_id, JSON.stringify({ name: d.code, reason: 'CessPoints voucher not used by its date' })]);
      return true;
    });
    if (done) { n++; await flagCommands(d.hash).catch(() => {}); }
  }
  return n;
}

/** Staff correction: add points (a lot lasting 90 days) or take them away. Positive adds, negative takes. */
export async function adjust(customerId: string, points: number, note: string, adminId: string, isTest = false): Promise<'ok' | 'not_enough'> {
  if (points > 0) {
    await q(`insert into point_lots (customer_id, is_test, source, points, remaining, expires_at, note, created_by)
             values ($1,$2,'adjust',$3,$3, now() + make_interval(days => $4), $5, $6)`, [customerId, isTest, points, POINTS_DAYS, note, adminId]);
    return 'ok';
  }
  try {
    await tx(async (c) => {
      await c.query('select id from customers where id = $1 for update', [customerId]);
      await takePoints(c, customerId, isTest, -points);
      await c.query(`insert into point_spends (customer_id, is_test, kind, points, note, created_by) values ($1,$2,'adjust',$3,$4,$5)`,
        [customerId, isTest, -points, note, adminId]);
    });
    return 'ok';
  } catch (e) {
    if ((e as Error).message === 'not_enough') return 'not_enough';
    throw e;
  }
}

export type PointEvent = { at: Date; points: number; what: string };

/** Last movements for My plan: earned, spent, expired. */
export async function history(customerId: string, isTest = false): Promise<PointEvent[]> {
  return q<PointEvent>(
    `select * from (
       select l.created_at at, l.points, case when l.source = 'order' then 'Bought ' || p.name || ' at ' || lo.name else coalesce(l.note, 'Added by Cesspro') end what
         from point_lots l left join orders o on o.id = l.order_id left join plans p on p.id = o.plan_id left join lodges lo on lo.id = o.lodge_id
        where l.customer_id = $1 and l.is_test = $2
       union all
       select s.created_at, -s.points, case when s.kind = 'reward' then 'Free ' || p.name || ' at ' || lo.name else coalesce(s.note, 'Taken off by Cesspro') end
         from point_spends s left join orders o on o.id = s.order_id left join plans p on p.id = o.plan_id left join lodges lo on lo.id = o.lodge_id
        where s.customer_id = $1 and s.is_test = $2
       union all
       select l.expires_at, -l.remaining, 'Expired after ${POINTS_DAYS} days'
         from point_lots l where l.customer_id = $1 and l.is_test = $2 and l.remaining > 0 and l.expires_at <= now()
     ) h order by at desc limit 20`, [customerId, isTest]);
}
