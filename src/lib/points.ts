import 'server-only';
import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { LODGE_ON_PANEL } from './on-panel';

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

export type RedeemResult = { ok: true; reference: string; orderId: string } | { ok: false; reason: 'no_plan' | 'not_enough' | 'sold_out' | 'no_router' };

/**
 * Swap points for a plan. In one transaction: make an order paid with points, hold a code, fulfil it with the
 * same function a paid order uses, take the points. Any failure undoes all of it, so points are never lost
 * without a code and a code never leaves without the points.
 */
export async function redeem(customerId: string, planId: string, isTest = false): Promise<RedeemResult> {
  const plan = await one<{ id: string; lodge_id: string; points_cost: number; on_panel: boolean }>(
    `select p.id, p.lodge_id, p.points_cost, ${LODGE_ON_PANEL} on_panel from plans p join lodges l on l.id = p.lodge_id
      where p.id = $1 and p.active and l.active and p.points_cost is not null`, [planId]);
  if (!plan) return { ok: false, reason: 'no_plan' };
  if (!plan.on_panel) return { ok: false, reason: 'no_router' };
  const reference = `CP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  try {
    return await tx(async (c) => {
      // One redemption at a time per customer: two taps at once cannot spend the same points twice.
      await c.query('select id from customers where id = $1 for update', [customerId]);
      const o = (await c.query<{ id: string }>(
        `insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo, fee_kobo, points_spent, is_test, note)
         values ($1,$2,$3,$4,0,0,$5,$6,'paid with CessPoints') returning id`,
        [reference, customerId, plan.lodge_id, plan.id, plan.points_cost, isTest])).rows[0];
      await takePoints(c, customerId, isTest, plan.points_cost);
      const held = (await c.query<{ hold_code: string | null }>('select hold_code($1, 5)', [o.id])).rows[0];
      if (!held?.hold_code) throw new Error('sold_out');
      const f = (await c.query<{ status: string }>('select status from fulfil_order($1, 0, $2)', [reference, JSON.stringify({ points: plan.points_cost })])).rows[0];
      if (f?.status !== 'fulfilled') throw new Error('sold_out');
      await c.query(`insert into point_spends (customer_id, is_test, kind, points, order_id) values ($1,$2,'reward',$3,$4)`,
        [customerId, isTest, plan.points_cost, o.id]);
      return { ok: true as const, reference, orderId: o.id };
    });
  } catch (e) {
    const m = (e as Error).message;
    if (m === 'not_enough' || m === 'sold_out') return { ok: false, reason: m };
    throw e;
  }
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
