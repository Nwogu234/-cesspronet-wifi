import Link from 'next/link';
import { notFound } from 'next/navigation';
import { one, q } from '@/lib/db';
import { currentCustomer } from '@/lib/auth';
import { hotspotLoginUrl, naira, serviceFeeKobo } from '@/lib/format';
import { testMode } from '@/lib/mode';
import { ordersForCustomer } from '@/lib/orders';
import { balance, rewards } from '@/lib/points';
import { buy } from '../../actions';
import { Notices } from '../../notices';
import { InstallPrompt } from '../../pwa';

const MESSAGES: Record<string, string> = {
  out_of_stock: 'Sorry, that plan just sold out at this lodge. Please pick another plan.',
  no_plan: 'That plan is no longer on sale.',
  payment_unavailable: 'We could not reach the payment service. Please try again in a minute.',
};

function greeting(): string {
  const h = Number(new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', hour12: false }));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default async function LodgePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ e?: string }> }) {
  const { slug } = await params;
  const { e } = await searchParams;
  const lodge = await one<{ id: string; name: string; hotspot_login_url: string | null }>('select id, name, hotspot_login_url from lodges where slug = $1 and active', [slug]);
  if (!lodge) notFound();
  const test = await testMode();
  const customer = await currentCustomer();
  const plans = await q<{ id: string; name: string; price_kobo: number; duration_label: string; data_label: string | null; speed_label: string | null; devices: number; available: string }>(
    `select p.id, p.name, p.price_kobo, p.duration_label, p.data_label, p.speed_label, p.devices, s.available
       from plans p join ${test ? 'plan_stock_test' : 'plan_stock'} s on s.plan_id = p.id
      where p.lodge_id = $1 and p.active order by p.sort_order, p.price_kobo`, [lodge.id]);
  const [orders, pts, offers] = customer ? await Promise.all([ordersForCustomer(customer.id, test), balance(customer.id, test), rewards(test)]) : [[], null, []];
  // The free plan to aim for: the cheapest reward at this lodge, else anywhere.
  const here = offers.filter((o) => o.lodge_id === lodge.id);
  const goal = Math.min(...(here.length ? here : offers).map((o) => o.points_cost), Infinity);
  const latest = orders.find((o) => o.lodge_id === lodge.id && o.status === 'fulfilled' && o.code && o.code_state !== 'revoked');
  const fee = serviceFeeKobo();
  const first = customer?.full_name.split(/\s+/)[0];
  return (
    <>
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
                <span className="quick-s">{pts.points >= goal ? 'Enough for a free plan' : `${(goal - pts.points).toLocaleString()} to a free plan`}</span>
              </> : <span className="quick-s">1 point for every ₦10</span>}
            </Link>
          )}
        </div>
      )}

      <InstallPrompt />
      <Notices lodgeIds={[lodge.id]} />
      {e && MESSAGES[e] && <div className="note bad">{MESSAGES[e]}</div>}

      <div className="section-head">
        <h2 id="plans">Choose a plan</h2>
        {fee > 0 && <span className="muted">+ {naira(fee)} fee at checkout</span>}
      </div>
      <p className="pay-tip">Bank page not loading? On the payment page, choose <b>Pay with Transfer</b> or <b>USSD</b>.</p>
      {plans.length === 0 && <div className="note warn">No plans are on sale here yet.</div>}
      <div className="plan-list">
        {plans.map((p) => {
          const inStock = Number(p.available) > 0;
          return (
            <form action={buy} className={`plan-row${inStock ? '' : ' off'}`} key={p.id}>
              <input type="hidden" name="plan" value={p.id} />
              <input type="hidden" name="slug" value={slug} />
              <div className="plan-row-main">
                <div className="plan-row-name">{p.name}</div>
                <div className="plan-row-specs">
                  {[p.duration_label, p.data_label ?? 'Unlimited data', p.speed_label, `${p.devices} device${p.devices > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="plan-row-buy">
                <div className="plan-row-price">{naira(p.price_kobo)}</div>
                <button disabled={!inStock} aria-label={inStock ? `Buy ${p.name} for ${naira(p.price_kobo)}` : `${p.name} is sold out`}>{inStock ? 'Buy' : 'Sold out'}</button>
              </div>
            </form>
          );
        })}
      </div>
      {!customer && <p className="muted center">Every plan earns CessPoints: 1 point for each ₦10. <Link href="/earn">How points work</Link></p>}

      <div className="list-group">
        <a href={hotspotLoginUrl(lodge.hotspot_login_url)} className="list-row">
          <span className="list-ico">🔑</span>
          <span className="list-txt"><b>I already have a code</b><small>Opens the WiFi login page. Works only on the {lodge.name} WiFi.</small></span>
        </a>
        <details className="list-row">
          <summary><span className="list-ico">💳</span><span className="list-txt"><b>Payment page not loading?</b><small>Tap for help</small></span></summary>
          <p>Some bank and wallet pages only open once you are online. Switch on mobile data for a minute to finish paying, or choose USSD if it is offered. Your code will be waiting in My WiFi.</p>
        </details>
        <Link href="/how-it-works" className="list-row">
          <span className="list-ico">❓</span>
          <span className="list-txt"><b>How it works</b><small>Buying, connecting and lost codes</small></span>
        </Link>
      </div>
    </>
  );
}
