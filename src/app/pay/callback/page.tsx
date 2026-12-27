import Link from 'next/link';
import { notFound } from 'next/navigation';
import { currentCustomer, requireCustomer } from '@/lib/auth';
import { hotspotLoginUrl, naira, when } from '@/lib/format';
import { settle } from '@/lib/orders';
import { pointsForOrder, voucherWith, vouchers } from '@/lib/points';
import { vapidPublicKey } from '@/lib/push';
import { PushOptIn } from '../../push-optin';
import { ContactLinks } from '../../contact-links';
import { CopyCode } from '../../copy-code';

export default async function Callback({ searchParams }: { searchParams: Promise<{ reference?: string; trxref?: string }> }) {
  const sp = await searchParams;
  const reference = sp.reference ?? sp.trxref ?? '';
  // Hotspot sign-in browsers sometimes drop the login cookie. The reference is long and random and only the
  // buyer has it, so a recent order is shown without a login. Older ones need a login.
  const customer = await currentCustomer();
  // Never trust the browser arriving here: settle() asks Paystack itself.
  const order = reference ? await settle(reference) : null;
  if (!order) notFound();
  if (customer && order.customer_id !== customer.id) notFound();
  if (!customer && Date.now() - new Date(order.created_at).getTime() > 6 * 3600_000) {
    await requireCustomer(`/pay/callback?reference=${encodeURIComponent(reference)}`);
  }

  if (order.status === 'fulfilled' && order.code) {
    const key = vapidPublicKey();
    const earned = order.points_spent > 0 ? 0 : await pointsForOrder(order.id);
    // A CessPoints voucher of 2 or 3 days: show every day's code, in the order to use them.
    const voucher = order.use_by ? (await vouchers(order.customer_id, order.is_test, order.voucher_of ?? order.id))[0] : null;
    const moreDays = voucher && voucher.days.length > 1 ? voucher.days.filter((d) => d.code && d.code !== order.code) : [];
    // The free days added at checkout with this paid plan.
    const withId = order.use_by ? null : await voucherWith(order.id);
    const added = withId ? (await vouchers(order.customer_id, order.is_test, withId))[0] : null;
    const connect = `${hotspotLoginUrl(order.hotspot_login_url)}?username=${encodeURIComponent(order.code)}${order.code_password ? `&password=${encodeURIComponent(order.code_password)}` : ''}`;
    return (
      <>
        <div className="done-head">
          <div className="done-tick" aria-hidden="true">✓</div>
          <h1>{order.use_by ? 'Your free days' : order.points_spent > 0 ? 'Paid with CessPoints' : 'Payment received'}</h1>
          <p className="muted">{added || moreDays.length ? `Here are your WiFi codes for ${order.lodge_name}.` : `Here is your WiFi code for ${order.lodge_name}.`}</p>
        </div>
        <section className="ticket">
          <div className="ticket-top"><span>{order.lodge_name}</span><span className="ticket-plan">{moreDays.length ? `Day 1 of ${moreDays.length + 1} · ` : ''}{order.plan_name}</span></div>
          <div className="ticket-code">{order.code}</div>
          {order.code_password && <div className="ticket-pw">Password <b>{order.code_password}</b></div>}
          <div className="ticket-actions">
            <a className="btn" href={connect}>Connect now</a>
            <CopyCode code={order.code} />
          </div>
          <p className="ticket-hint">Connect only opens on the {order.lodge_name} WiFi.</p>
          <div className="ticket-foot">
            <span>{order.duration_label} · {order.data_label ?? 'Unlimited'} · {order.devices} device{order.devices > 1 ? 's' : ''}</span>
            <span>Saved in My WiFi.</span>
          </div>
        </section>
        {added && (
          <>
            <h2>Your free day{added.total > 1 ? 's' : ''} ({added.points.toLocaleString()} CessPoints)</h2>
            {added.days.map((d, i) => (
              <section className="ticket" key={d.order_id}>
                <div className="ticket-top"><span>{added.lodge_name}</span><span className="ticket-plan">{d.covers > 1 ? `${d.covers} free days` : `Free day${added.days.length > 1 ? ` ${i + 1} of ${added.days.length}` : ''}`}</span></div>
                <div className="ticket-code">{d.code}</div>
                {d.code_password && <div className="ticket-pw">Password <b>{d.code_password}</b></div>}
                <div className="ticket-actions"><CopyCode code={d.code!} /></div>
                <p className="ticket-hint">Unlimited for {d.covers > 1 ? `${d.covers} days, one code` : '1 day'}. {added.days.length > 1 && i > 0 ? `Use when free day ${i} ends.` : 'Use it before or after your plan.'}</p>
              </section>
            ))}
            {added.use_by && <div className="note">Start your free day{added.total > 1 ? 's' : ''} by {when(added.use_by)}, or {added.days.length > 1 ? 'they stop' : 'it stops'} working. Saved under CessPoints.</div>}
          </>
        )}
        {moreDays.map((d, i) => (
          <section className="ticket" key={d.order_id}>
            <div className="ticket-top"><span>{order.lodge_name}</span><span className="ticket-plan">Day {i + 2} of {moreDays.length + 1} · {order.plan_name}</span></div>
            <div className="ticket-code">{d.code}</div>
            {d.code_password && <div className="ticket-pw">Password <b>{d.code_password}</b></div>}
            <div className="ticket-actions"><CopyCode code={d.code!} /></div>
            <p className="ticket-hint">Use when day {i + 1} ends.</p>
          </section>
        ))}
        {order.use_by && <div className="note">Start by {when(order.use_by)}, or {moreDays.length ? 'these codes stop' : 'this code stops'} working. Saved under CessPoints.</div>}
        {earned > 0 && (
          <Link href="/earn" className="points-strip">
            <span className="points-strip-star" aria-hidden="true">★</span>
            <span><b>+{earned.toLocaleString()} CessPoints</b><small>Earned with this plan. See your points</small></span>
            <span className="chev" aria-hidden="true">›</span>
          </Link>
        )}
        <div className="note">
          <strong>To connect:</strong> join the {order.lodge_name} WiFi and type this code on the login page{order.code_password ? ' (capital and small letters matter)' : ''}.
        </div>
        <h2>Receipt</h2>
        <div className="scroll"><table><tbody>
          <tr><th>Plan</th><td>{order.plan_name} ({order.duration_label}{order.data_label ? `, ${order.data_label}` : ''}, {order.devices} device{order.devices > 1 ? 's' : ''})</td></tr>
          <tr><th>Lodge</th><td>{order.lodge_name}</td></tr>
          {order.points_spent > 0 ? <tr><th>Paid with</th><td>{order.points_spent.toLocaleString()} CessPoints</td></tr> : <>
          {order.fee_kobo > 0 && <><tr><th>Plan price</th><td>{naira(order.amount_kobo - order.fee_kobo)}</td></tr>
          <tr><th>Payment fee</th><td>{naira(order.fee_kobo)}</td></tr></>}
          <tr><th>{order.fee_kobo > 0 ? 'Total paid' : 'Amount'}</th><td>{naira(order.amount_kobo)}</td></tr></>}
          <tr><th>Paid</th><td>{when(order.paid_at)}</td></tr>
          <tr><th>Reference</th><td>{order.reference}</td></tr>
        </tbody></table></div>
        <h2>Need help?</h2>
        <ContactLinks subject={`WiFi code help ${order.reference}`} />
        {key && <PushOptIn publicKey={key} lodge={order.lodge_slug} compact />}
      </>
    );
  }
  if (order.status === 'refund_needed' || order.status === 'refunded') {
    return (
      <div className="card">
        <h1>Paid, but we ran out of codes</h1>
        <div className="note warn">Sorry. Your {naira(order.amount_kobo)} will be refunded. Reference: <strong>{order.reference}</strong></div>
        <ContactLinks subject={`Refund ${order.reference}`} />
      </div>
    );
  }
  return (
    <div className="card">
      <h1>Payment not confirmed yet</h1>
      <p>Bank transfers can take a minute or two.</p>
      <p><a className="btn" href={`/pay/callback?reference=${encodeURIComponent(order.reference)}`}>Check again</a></p>
      <p className="muted">Do not pay again. Your code will appear in <Link href="/my-plan">My WiFi</Link>. Reference: {order.reference}</p>
    </div>
  );
}
