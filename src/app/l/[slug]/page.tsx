import Link from 'next/link';
import { notFound } from 'next/navigation';
import { one } from '@/lib/db';
import { currentCustomer } from '@/lib/auth';
import { hotspotLoginUrl } from '@/lib/format';
import { testMode } from '@/lib/mode';
import { LODGE_ON_PANEL } from '@/lib/on-panel';
import { ordersForCustomer } from '@/lib/orders';
import { balance, rewards } from '@/lib/points';
import { Notices } from '../../notices';
import { InstallPrompt } from '../../pwa';
import { LodgePlans } from '../../lodge-plans';
import { RememberLodge } from '../../remember-lodge';
import { LODGE_COOKIE_DAYS } from '@/lib/lodge-choice';

const MESSAGES: Record<string, string> = {
  out_of_stock: 'Sorry, that plan just sold out at this lodge. Please pick another plan.',
  no_plan: 'That plan is no longer on sale.',
  payment_unavailable: 'We could not reach the payment service. Please try again in a minute.',
  no_router: 'This lodge is not connected yet. Codes go on sale soon.',
};

function greeting(): string {
  const h = Number(new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', hour12: false }));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default async function LodgePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ e?: string }> }) {
  const { slug } = await params;
  const { e } = await searchParams;
  const lodge = await one<{ id: string; name: string; hotspot_login_url: string | null; on_panel: boolean }>(
    `select l.id, l.name, l.hotspot_login_url, ${LODGE_ON_PANEL} on_panel from lodges l where l.slug = $1 and l.active`, [slug]);
  if (!lodge) notFound();
  const test = await testMode();
  const customer = await currentCustomer();
  const [orders, pts, offers] = customer ? await Promise.all([ordersForCustomer(customer.id, test), balance(customer.id, test), rewards(test)]) : [[], null, []];
  // The free plan to aim for: the cheapest reward at this lodge (other lodges' plans are never shown here).
  const goal = Math.min(...offers.filter((o) => o.lodge_id === lodge.id).map((o) => o.points_cost), Infinity);
  const latest = orders.find((o) => o.lodge_id === lodge.id && o.status === 'fulfilled' && o.code && o.code_state !== 'revoked');
  const first = customer?.full_name.split(/\s+/)[0];
  return (
    <>
      <RememberLodge slug={slug} days={LODGE_COOKIE_DAYS} loggedIn={Boolean(customer)} />
      <section className="app-hello">
        <div>
          <p className="app-hello-sub">{customer ? `${greeting()}, ${first}` : 'Welcome'}</p>
          <h1>{lodge.name}</h1>
        </div>
        <Link href="/wifi?choose=1" className="chip">Change lodge</Link>
      </section>

      {(latest || pts) && (
        <div className="quick">
          {latest && (
            <Link href="/my-plan" className="quick-card dark">
              <span className="quick-k">Your last code</span>
              <span className="quick-code">{latest.code}</span>
              <span className="quick-s">{latest.plan_name} · tap to see all</span>
            </Link>
          )}
          {pts && (
            <Link href="/earn" className="quick-card">
              <span className="quick-k">CessPoints</span>
              <span className="quick-big">{pts.points.toLocaleString()}</span>
              {Number.isFinite(goal) ? <>
                <span className="meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (pts.points / goal) * 100)}%` }} /></span>
                <span className="quick-s">{pts.points >= goal ? 'Free day ready' : `${(goal - pts.points).toLocaleString()} to a free day`}</span>
              </> : <span className="quick-s">1 point for every ₦10</span>}
            </Link>
          )}
        </div>
      )}

      <InstallPrompt />
      <Notices lodgeIds={[lodge.id]} />
      {e && MESSAGES[e] && <div className="note bad">{MESSAGES[e]}</div>}

      <LodgePlans lodgeId={lodge.id} onPanel={lodge.on_panel} />
      {!customer && <p className="muted center">Every plan earns CessPoints: 1 point for each ₦10. <Link href="/earn">How points work</Link></p>}

      <div className="list-group">
        <a href={hotspotLoginUrl(lodge.hotspot_login_url)} className="list-row">
          <span className="list-ico">🔑</span>
          <span className="list-txt"><b>I already have a code</b><small>Opens the WiFi login page</small></span>
        </a>
        <Link href="/how-it-works" className="list-row">
          <span className="list-ico">❓</span>
          <span className="list-txt"><b>How it works</b><small>Buying, connecting and lost codes</small></span>
        </Link>
      </div>
    </>
  );
}
