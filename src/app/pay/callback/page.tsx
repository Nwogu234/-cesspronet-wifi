import Link from 'next/link';
import { notFound } from 'next/navigation';
import { currentCustomer, requireCustomer } from '@/lib/auth';
import { hotspotLoginUrl, naira, when } from '@/lib/format';
import { settle } from '@/lib/orders';
import { pointsForOrder } from '@/lib/points';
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
    const connect = `${hotspotLoginUrl(order.hotspot_login_url)}?username=${encodeURIComponent(order.code)}${order.code_password ? `&password=${encodeURIComponent(order.code_password)}` : ''}`;
    return (
      <>
        <div className="done-head">
          <div className="done-tick" aria-hidden="true">✓</div>
          <h1>{order.points_spent > 0 ? 'Paid with CessPoints' : 'Payment received'}</h1>
          <p className="muted">Here is your WiFi code for {order.lodge_name}.</p>
        </div>
        <section className="ticket">
          <div className="ticket-top"><span>{order.lodge_name}</span><span className="ticket-plan">{order.plan_name}</span></div>
          <div className="ticket-code">{order.code}</div>
          {order.code_password && <div className="ticket-pw">Password <b>{order.code_password}</b></div>}
          <div className="ticket-actions">
            <a className="btn" href={connect}>Connect now</a>
            <CopyCode code={order.code} />
          </div>
          <p className="ticket-hint">Connect only opens on the {order.lodge_name} WiFi.</p>
          <div className="ticket-foot">
            <span>{order.duration_label} · {order.data_label ?? 'Unlimited'} · {order.devices} device{order.devices > 1 ? 's' : ''}</span>
            <span>Saved in My WiFi, so you can find it again any time.</span>
          </div>
        </section>
        {earned > 0 && (
          <Link href="/earn" className="points-strip">
            <span className="points-strip-star" aria-hidden="true">★</span>
            <span><b>+{earned.toLocaleString()} CessPoints</b><small>Earned with this plan. See your points</small></span>
            <span className="chev" aria-hidden="true">›</span>
          </Link>
        )}
        <div className="note">
          <strong>How to connect:</strong> join the Cesspro Networks WiFi at {order.lodge_name}. When the login page opens, type this code exactly as shown{order.code_password ? ' (capital and small letters matter)' : ''}.
        </div>
        <h2>Receipt</h2>
        <div className="scroll"><table><tbody>
          <tr><th>Plan</th><td>{order.plan_name} ({order.duration_label}{order.data_label ? `, ${order.data_label}` : ''}, {order.devices} device{order.devices > 1 ? 's' : ''})</td></tr>
          <tr><th>Lodge</th><td>{order.lodge_name}</td></tr>
          {order.points_spent > 0 ? <tr><th>Paid with</th><td>{order.points_spent.toLocaleString()} CessPoints</td></tr> : <>
          {order.fee_kobo > 0 && <><tr><th>Plan price</th><td>{naira(order.amount_kobo - order.fee_kobo)}</td></tr>
          <tr><th>Service fee</th><td>{naira(order.fee_kobo)}</td></tr></>}
          <tr><th>{order.fee_kobo > 0 ? 'Total paid' : 'Amount'}</th><td>{naira(order.amount_kobo)}</td></tr></>}
          <tr><th>Paid</th><td>{when(order.paid_at)}</td></tr>
          <tr><th>Reference</th><td>{order.reference}</td></tr>
        </tbody></table></div>
        <p className="muted small">This code only works at {order.lodge_name}. You can find it again any time under <Link href="/my-plan">My WiFi</Link>.</p>
        <h2>Need help?</h2>
        <ContactLinks subject={`WiFi code help ${order.reference}`} />
        {key && <PushOptIn publicKey={key} lodge={order.lodge_slug} compact />}
      </>
    );
  }
  if (order.status === 'refund_needed' || order.status === 'refunded') {
    return (
      <div className="card">
        <h1>We received your payment but ran out of codes</h1>
        <div className="note warn">We are sorry. Your {naira(order.amount_kobo)} will be refunded to you. Our team has been alerted. Reference: <strong>{order.reference}</strong></div>
        <ContactLinks subject={`Refund ${order.reference}`} />
      </div>
    );
  }
  return (
    <div className="card">
      <h1>Payment not confirmed yet</h1>
      <p>We have not received confirmation of your payment. Bank transfers can take a minute or two.</p>
      <p><a className="btn" href={`/pay/callback?reference=${encodeURIComponent(order.reference)}`}>Check again</a></p>
      <p className="muted">If money left your account, do not pay again. Your code will also appear under <Link href="/my-plan">My WiFi</Link> once the payment is confirmed. Reference: {order.reference}</p>
    </div>
  );
}
