import Link from 'next/link';
import { requireCustomer } from '@/lib/auth';
import { hotspotLoginUrl, naira, when } from '@/lib/format';
import { ordersForCustomer, type OrderView } from '@/lib/orders';
import { testMode } from '@/lib/mode';
import { balance } from '@/lib/points';
import { vapidPublicKey } from '@/lib/push';
import { Notices } from '../notices';
import { PushOptIn } from '../push-optin';
import { CopyCode } from '../copy-code';
import { UsagePanel, usageOf, usageShort } from './usage';

const connectUrl = (o: OrderView) =>
  `${hotspotLoginUrl(o.hotspot_login_url)}?username=${encodeURIComponent(o.code ?? '')}${o.code_password ? `&password=${encodeURIComponent(o.code_password)}` : ''}`;

const allowance = (o: OrderView) =>
  `${o.duration_label} · ${o.data_label ?? 'Unlimited'}${o.speed_label ? ` · ${o.speed_label}` : ''} · ${o.devices} device${o.devices > 1 ? 's' : ''}`;

const bought = (o: OrderView) =>
  o.points_spent > 0 ? `Got ${when(o.paid_at ?? o.created_at)} for ${o.points_spent.toLocaleString()} CessPoints` : `Bought ${when(o.paid_at ?? o.created_at)} · ${naira(o.amount_kobo)}`;

export default async function MyWifi() {
  const customer = await requireCustomer('/my-plan');
  const test = await testMode();
  const [orders, pts] = await Promise.all([ordersForCustomer(customer.id, test), balance(customer.id, test)]);
  const key = vapidPublicKey();
  const lodgeIds = [...new Set(orders.map((o) => o.lodge_id))];
  // The big ticket shows the plan in use right now, or else the newest one. Everything else is listed below, newest first.
  // CessPoints free-day vouchers are listed on the CessPoints page; the big ticket prefers a bought plan unless a voucher is in use.
  const latest = orders.find((o) => usageOf(o).kind === 'active') ?? orders.find((o) => !o.use_by) ?? orders[0];
  const earlier = orders.filter((o) => o !== latest);
  return (
    <>
      <h1 className="page-title">My WiFi</h1>
      <Notices lodgeIds={lodgeIds} />

      {!latest && (
        <div className="empty">
          <div className="empty-ico" aria-hidden="true">📶</div>
          <b>No codes yet</b>
          <p className="muted">Your codes are saved here.</p>
          <Link className="btn" href="/wifi">Buy a plan</Link>
        </div>
      )}

      {latest && (
        <section className="ticket">
          <div className="ticket-top">
            <span>{latest.lodge_name}</span>
            <span className="ticket-plan">{latest.plan_name}</span>
          </div>
          {latest.status === 'fulfilled' && latest.code ? (
            <>
              <div className="ticket-code">{latest.code}</div>
              {latest.code_password && <div className="ticket-pw">Password <b>{latest.code_password}</b></div>}
              {latest.code_state === 'revoked' && <div className="note bad">This code has been cancelled.</div>}
              <UsagePanel u={usageOf(latest)} dark />
              <div className="ticket-actions">
                <a className="btn" href={connectUrl(latest)}>Connect</a>
                <CopyCode code={latest.code} />
              </div>
              <p className="ticket-hint">Connect only opens on the {latest.lodge_name} WiFi.</p>
            </>
          ) : (
            <div className="note warn">Paid, but no code was available. {latest.status === 'refunded' ? 'This has been refunded.' : 'A refund is on its way.'}</div>
          )}
          <div className="ticket-foot">
            <span>{allowance(latest)}</span>
            <span>{bought(latest)} · Ref {latest.reference}</span>
          </div>
        </section>
      )}


      <Link href="/earn" className="points-strip">
        <span className="points-strip-star" aria-hidden="true">★</span>
        <span><b>{pts.points.toLocaleString()} CessPoints</b><small>Free days with your next plan</small></span>
        <span className="chev" aria-hidden="true">›</span>
      </Link>

      {earlier.length > 0 && (
        <>
          <div className="section-head"><h2>All your plans</h2><span className="muted">{earlier.length} earlier</span></div>
          <div className="list-group">
            {earlier.map((o) => (
              <details className="list-row code-row" key={o.id}>
                <summary>
                  <span className="list-txt"><b>{o.use_by ? 'Free day' : o.plan_name} · {o.lodge_name}</b><small>{[usageShort(usageOf(o)), when(o.paid_at ?? o.created_at)].filter(Boolean).join(' · ')}</small></span>
                  <span className="code-row-code">{o.status === 'fulfilled' && o.code ? o.code : o.status === 'refunded' ? 'Refunded' : 'Refund due'}</span>
                </summary>
                <div className="code-row-body">
                  {o.code_password && <p>Password <b>{o.code_password}</b></p>}
                  {o.code_state === 'revoked' && <p className="bad-text">This code has been cancelled.</p>}
                  <UsagePanel u={usageOf(o)} />
                  <p className="muted small">{allowance(o)}<br />{bought(o)} · Ref {o.reference}</p>
                  {o.status === 'fulfilled' && o.code && usageOf(o).kind !== 'finished' && <div className="ticket-actions"><a className="btn sm" href={connectUrl(o)}>Connect</a><CopyCode code={o.code} small /></div>}
                </div>
              </details>
            ))}
          </div>
        </>
      )}

      {key && <PushOptIn publicKey={key} lodge={orders[0]?.lodge_slug} compact />}
      {latest && <p className="center"><Link className="btn alt" href={`/l/${latest.lodge_slug}`}>Buy another plan</Link></p>}
    </>
  );
}
