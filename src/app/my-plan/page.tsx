import Link from 'next/link';
import { currentCustomer } from '@/lib/auth';
import { one } from '@/lib/db';
import { LODGE_ON_PANEL } from '@/lib/on-panel';
import { hotspotLoginUrl, naira, when } from '@/lib/format';
import { ordersForCustomer, type OrderView } from '@/lib/orders';
import { testMode } from '@/lib/mode';
import { balance } from '@/lib/points';
import { vapidPublicKey } from '@/lib/push';
import { activeLodges, chosenLodge, currentLodge, LODGE_COOKIE_DAYS } from '@/lib/lodge-choice';
import { Notices } from '../notices';
import { LodgeAsk, LodgeBar, RememberLodge } from '../remember-lodge';
import { LodgePlans } from '../lodge-plans';
import { PushOptIn } from '../push-optin';
import { CopyCode } from '../copy-code';
import { InstallBar } from '../pwa';
import { UsagePanel, usageOf, usageShort } from './usage';

const connectUrl = (o: OrderView) =>
  `${hotspotLoginUrl(o.hotspot_login_url)}?username=${encodeURIComponent(o.code ?? '')}${o.code_password ? `&password=${encodeURIComponent(o.code_password)}` : ''}`;

const allowance = (o: OrderView) =>
  `${o.duration_label} · ${o.data_label ?? 'Unlimited'}${o.speed_label ? ` · ${o.speed_label}` : ''} · ${o.devices} device${o.devices > 1 ? 's' : ''}`;

const bought = (o: OrderView) =>
  o.points_spent > 0 ? `Got ${when(o.paid_at ?? o.created_at)} for ${o.points_spent.toLocaleString()} CessPoints` : `Bought ${when(o.paid_at ?? o.created_at)} · ${naira(o.amount_kobo)}`;

export default async function MyWifi() {
  // My WiFi is the app's home (CLEMENCE, 27 Dec: no separate Plans tab). Guests who are not logged in see their lodge's plans.
  const customer = await currentCustomer();
  const test = await testMode();
  const [orders, pts] = customer ? await Promise.all([ordersForCustomer(customer.id, test), balance(customer.id, test)]) : [[], null];
  const key = vapidPublicKey();
  // Everything is about the guest's lodge: the one on this phone, else their main lodge. None: ask first.
  const lodge = await currentLodge(customer?.id ?? null);
  const fromPhone = lodge && (await chosenLodge())?.id === lodge.id;
  const panel = lodge ? await one<{ on_panel: boolean }>(`select ${LODGE_ON_PANEL} on_panel from lodges l where l.id = $1`, [lodge.id]) : null;
  const here = lodge ? orders.filter((o) => o.lodge_id === lodge.id) : [];
  // Codes bought at other lodges never vanish: they sit behind a small "Codes from other lodges" link.
  const elsewhere = lodge ? orders.filter((o) => o.lodge_id !== lodge.id) : orders;
  // A plan that can still be used (not run out, not cancelled) goes on the big ticket. With none, the plans come first.
  const usable = (o: OrderView) => o.status === 'fulfilled' && Boolean(o.code) && o.code_state !== 'revoked' && usageOf(o).kind !== 'finished';
  // CessPoints free-day vouchers are listed on the CessPoints page; the big ticket prefers a bought plan unless a voucher is in use.
  const latest = here.find((o) => usageOf(o).kind === 'active') ?? here.find((o) => usable(o) && !o.use_by) ?? here.find(usable);
  const earlier = here.filter((o) => o !== latest);
  return (
    <>
      <h1 className="page-title">My WiFi</h1>
      <InstallBar />
      {lodge && fromPhone && <RememberLodge slug={lodge.slug} days={LODGE_COOKIE_DAYS} loggedIn={Boolean(customer)} />}
      {lodge && <LodgeBar name={lodge.name} />}
      <Notices lodgeIds={lodge ? [lodge.id] : []} />

      {!lodge && <LodgeAsk lodges={await activeLodges()} />}

      {lodge && !latest && (
        <>
          <LodgePlans lodgeId={lodge.id} onPanel={Boolean(panel?.on_panel)} />
          {!customer && <p className="muted center">Bought before? <Link href="/login?next=/my-plan">Log in</Link> to see your codes.</p>}
        </>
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
      {/* Under the plan card: one tap to be told before the data or the days run out. Hidden once alerts are on. */}
      {latest && key && customer && latest.status === 'fulfilled' && latest.code && (
        <PushOptIn publicKey={key} lodge={lodge?.slug} remind={latest.data_mb ? 'data' : 'time'} />
      )}


      {pts && <Link href="/earn" className="points-strip">
        <span className="points-strip-star" aria-hidden="true">★</span>
        <span><b>{pts.points.toLocaleString()} CessPoints</b><small>Free days with your next plan</small></span>
        <span className="chev" aria-hidden="true">›</span>
      </Link>}

      {earlier.length > 0 && (
        <>
          <div className="section-head"><h2>Earlier plans</h2><span className="muted">{earlier.length}</span></div>
          <PlanList orders={earlier} />
        </>
      )}

      {elsewhere.length > 0 && (
        <details className="other-lodges">
          <summary>{lodge ? `Codes from other lodges (${elsewhere.length})` : `Your codes (${elsewhere.length})`}</summary>
          <PlanList orders={elsewhere} />
        </details>
      )}

      {key && customer && !latest && <PushOptIn publicKey={key} lodge={lodge?.slug} compact />}
      {lodge && latest && <p className="center"><Link className="btn alt" href={`/l/${lodge.slug}#plans`}>Buy another plan</Link></p>}
    </>
  );
}

function PlanList({ orders }: { orders: OrderView[] }) {
  return (
          <div className="list-group">
            {orders.map((o) => (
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
  );
}
