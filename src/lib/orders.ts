import 'server-only';
import crypto from 'node:crypto';
import { one, q } from './db';
import { serviceFeeKobo } from './format';
import { deliverCode } from './notify';
import { checkStuckPayments, raiseAlert } from './alerts';
import { domainAllowed, payVia, startPayment, verifyPayment } from './paystack';
import { LODGE_ON_PANEL } from './on-panel';
import { attachVoucher, awardOrder, settleVoucher } from './points';

export type OrderView = {
  id: string; reference: string; status: string; is_test: boolean; amount_kobo: number; fee_kobo: number; created_at: Date; paid_at: Date | null;
  customer_id: string; lodge_id: string; lodge_slug: string; lodge_name: string; plan_name: string; duration_label: string; data_label: string | null;
  speed_label: string | null; devices: number; points_spent: number; voucher_of: string | null; use_by: Date | null; code: string | null; code_password: string | null; code_state: string | null;
  hotspot_login_url: string | null; first_used_at: Date | null; time_left_seconds: string | null; data_left_bytes: string | null; last_synced_at: Date | null;
  duration_minutes: number | null; data_mb: number | null; data_used_bytes: string | null; ends_at: Date | null; router_seen_at: Date | null;
  /** Bytes in the code's sessions open right now (not yet in the router's user total). Added only for display. */
  open_bytes: string | null;
  /** Longest open session's uptime, in seconds (from the same report). */
  open_uptime: string | null;
  /** The router's own total for the code's ended sessions, from its latest user list. */
  user_bytes: string | null;
};

const ORDER_SELECT = `
  select o.id, o.reference, o.status, o.is_test, o.amount_kobo, o.fee_kobo, o.created_at, o.paid_at, o.customer_id,
         o.lodge_id, l.slug as lodge_slug, l.name as lodge_name, l.hotspot_login_url, p.name as plan_name, p.duration_label, p.data_label, p.speed_label, p.devices, p.duration_minutes, p.data_mb, o.points_spent, o.voucher_of, o.use_by,
         case when o.status = 'fulfilled' then c.code end as code,
         case when o.status = 'fulfilled' then c.password end as code_password,
         case when o.status = 'fulfilled' then c.state::text end as code_state,
         c.first_used_at, c.time_left_seconds, c.data_left_bytes, c.last_synced_at, c.data_used_bytes, c.ends_at,
         (select rt.last_seen_at from routers rt where rt.lodge_id = o.lodge_id) as router_seen_at,
         case when o.status = 'fulfilled' and c.code is not null then
           (select sum(coalesce(rs.bytes_in, 0) + coalesce(rs.bytes_out, 0)) from router_sessions rs join routers rt on rt.id = rs.router_id
             where rt.lodge_id = o.lodge_id and rs.user_name = c.code) end as open_bytes,
         case when o.status = 'fulfilled' and c.code is not null then
           (select max(rs.uptime_seconds) from router_sessions rs join routers rt on rt.id = rs.router_id
             where rt.lodge_id = o.lodge_id and rs.user_name = c.code) end as open_uptime,
         case when o.status = 'fulfilled' and c.code is not null then
           (select ru.bytes_in + ru.bytes_out from router_users ru join routers rt on rt.id = ru.router_id
             where rt.lodge_id = o.lodge_id and ru.name = c.code limit 1) end as user_bytes
  from orders o
  join lodges l on l.id = o.lodge_id
  join plans p on p.id = o.plan_id
  left join codes c on c.id = o.code_id`;

export const orderByReference = (reference: string) => one<OrderView>(`${ORDER_SELECT} where o.reference = $1`, [reference]);
/** A customer's bought plans. Test orders only show while staff test mode is on, real ones only while it is off. */
export const ordersForCustomer = (customerId: string, isTest = false) =>
  q<OrderView>(`${ORDER_SELECT} where o.customer_id = $1 and o.is_test = $2 and o.status in ('fulfilled','refund_needed','refunded') order by o.created_at desc limit 500`, [customerId, isTest]);

/** Create the order, hold a code, and return where to send the buyer. */
export async function beginCheckout(customer: { id: string; phone: string | null; email: string | null }, planId: string, isTest = false, freeDays = 0):
  Promise<{ ok: true; url: string } | { ok: false; reason: 'no_plan' | 'out_of_stock' | 'payment_unavailable' | 'no_router' }> {
  const plan = await one<{ id: string; lodge_id: string; price_kobo: number; name: string; on_panel: boolean }>(
    `select p.id, p.lodge_id, p.price_kobo, p.name, ${LODGE_ON_PANEL} on_panel from plans p join lodges l on l.id = p.lodge_id
      where p.id = $1 and p.active and p.voucher_days is null and l.active`, [planId]);
  if (!plan) return { ok: false, reason: 'no_plan' };
  if (!plan.on_panel) return { ok: false, reason: 'no_router' };

  const fee = serviceFeeKobo();
  const total = plan.price_kobo + fee;
  const reference = `CW-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const order = await one<{ id: string }>(
    `insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo, fee_kobo, is_test) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [reference, customer.id, plan.lodge_id, plan.id, total, fee, isTest]);
  if (!isTest) await checkStuckPayments(plan.lodge_id).catch(() => {});
  const holdMinutes = Number(process.env.HOLD_MINUTES) || 20;
  const held = await one<{ hold_code: string | null }>('select hold_code($1, $2)', [order!.id, holdMinutes]);
  if (!held?.hold_code) {
    await q(`update orders set status = 'abandoned', note = 'out of stock at checkout' where id = $1`, [order!.id]);
    return { ok: false, reason: 'out_of_stock' };
  }
  // CessPoints free days, only with a plan bought now: hold the voucher's codes. Points move only once this order is paid.
  const withDays = freeDays > 0 ? await attachVoucher(order!.id, freeDays, holdMinutes) : 0;
  try {
    const url = await startPayment({
      reference,
      amountKobo: total,
      email: customer.email ?? `${customer.phone ?? customer.id}@wifi.cesspro.invalid`,
      metadata: { order_id: order!.id, plan: plan.name, phone: customer.phone ?? '',
        plan_price: `NGN ${plan.price_kobo / 100}`, service_fee: `NGN ${fee / 100}`, ...(withDays ? { free_days: String(withDays) } : {}) },
    }, isTest);
    return { ok: true, url };
  } catch (e) {
    console.error(e);
    await q('select release_hold($1)', [order!.id]);
    await q('select release_hold(id) from orders where free_with = $1', [order!.id]);
    return { ok: false, reason: 'payment_unavailable' };
  }
}

/**
 * Check with Paystack and, if paid, hand out exactly one code. Safe to call from the webhook
 * and the callback page at the same time, and any number of times.
 */
export async function settle(reference: string, opts: { fakePaid?: boolean } = {}): Promise<OrderView | null> {
  const before = await one<{ id: string; status: string; amount_kobo: number; is_test: boolean }>('select id, status, amount_kobo, is_test from orders where reference = $1', [reference]);
  if (!before) return null;
  if (!['pending', 'abandoned'].includes(before.status)) return orderByReference(reference);

  let paid = false, amount = 0, raw: unknown = null;
  // A real order is only ever settled by asking Paystack with the real key. The pretend page can settle
  // a test order (when no test key is set) or anything on a site that runs in pretend mode.
  if (payVia(before.is_test) === 'fake') {
    paid = opts.fakePaid === true; amount = before.amount_kobo; raw = { fake: true };
  } else {
    const v = await verifyPayment(reference, before.is_test);
    // Checked again here on purpose: the payment's Paystack domain must match the kind of order, or nothing is released.
    paid = v.paid && domainAllowed(v.domain, before.is_test); amount = v.amountKobo; raw = v.raw;
  }
  if (!paid) return orderByReference(reference);

  // Money arrived for a checkout we had given up on: reopen it so it is either fulfilled or flagged for refund.
  await q(`update orders set status = 'pending' where reference = $1 and status = 'abandoned'`, [reference]);
  const r = await one<{ status: string; code_id: string | null; already_done: boolean }>(
    'select status, code_id, already_done from fulfil_order($1, $2, $3)', [reference, amount, JSON.stringify(raw)]);
  const order = await orderByReference(reference);
  // The CessPoints voucher ticked at checkout: points taken and codes handed out together, once.
  const free = order?.status === 'fulfilled' ? await settleVoucher(order.id).catch((e) => { console.error(e); return []; }) : [];
  for (const fd of free) {
    const f = await one<OrderView>(`${ORDER_SELECT} where o.id = $1`, [fd.orderId]);
    const cust = await one<{ phone: string | null; email: string | null }>('select phone, email from customers where id = $1', [order!.customer_id]);
    if (f?.code) await deliverCode({ orderId: f.id, codeId: fd.codeId, code: f.code, password: f.code_password,
      plan: `${f.plan_name} (free, CessPoints)`, lodge: f.lodge_name, phone: cust!.phone, email: cust!.email }).catch((e) => console.error(e));
  }
  // CessPoints for the plan, after the voucher, so a plan never pays for its own free days. One lot per order.
  if (order?.status === 'fulfilled') await awardOrder(order.id).catch((e) => console.error(e));
  if (!r || !order || r.already_done) return order;

  if (r.status === 'fulfilled' && order.code) {
    const cust = await one<{ phone: string | null; email: string | null }>('select phone, email from customers where id = $1', [order.customer_id]);
    await deliverCode({ orderId: order.id, codeId: r.code_id!, code: order.code, password: order.code_password,
      plan: order.plan_name, lodge: order.lodge_name, phone: cust!.phone, email: cust!.email }).catch((e) => console.error(e));
    if (!order.is_test) await lowStockCheck(order.id).catch((e) => console.error(e));
  } else if (order.is_test) {
    // test orders never raise staff alerts
  } else if (r.status === 'refund_needed') {
    await raiseAlert({ kind: 'refund_needed', lodgeId: order.lodge_id, urgent: true, dedupeKey: `refund:${reference}`,
      title: `Refund needed at ${order.lodge_name}`,
      body: `Order ${reference} was paid, but ${order.lodge_name} has no "${order.plan_name}" codes left.\nRefund it in Paystack and upload more codes.`,
      link: '/admin/sales' });
  } else if (r.status === 'failed') {
    await raiseAlert({ kind: 'wrong_amount', lodgeId: order.lodge_id, urgent: true, dedupeKey: `amount:${reference}`,
      title: `Wrong amount paid at ${order.lodge_name}`,
      body: `Order ${reference} was paid with the wrong amount. No code was given.\nCheck it in Paystack.`, link: '/admin/sales' });
  }
  return orderByReference(reference);
}

async function lowStockCheck(orderId: string) {
  const s = await one<{ lodge_id: string; plan_id: string; lodge_name: string; plan_name: string; available: string; low_stock_threshold: number }>(
    `select s.lodge_id, s.plan_id, s.lodge_name, s.plan_name, s.available, s.low_stock_threshold
       from plan_stock s join orders o on o.plan_id = s.plan_id where o.id = $1`, [orderId]);
  if (!s) return;
  const left = Number(s.available);
  // alert when the level is crossed and again when the last code goes, not on every sale
  if (left === s.low_stock_threshold || left === 0) {
    await raiseAlert({ kind: 'low_stock', lodgeId: s.lodge_id, dedupeKey: `stock:${s.plan_id}:${left}`,
      title: left === 0 ? `${s.lodge_name}: ${s.plan_name} sold out` : `${s.lodge_name}: ${s.plan_name} running low`,
      body: `${s.lodge_name} / ${s.plan_name}: ${left} codes left. Upload more.`, link: '/admin/upload' });
  }
}
