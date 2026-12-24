import Link from 'next/link';
import { notFound } from 'next/navigation';
import { one, q } from '@/lib/db';
import { hotspotLoginUrl, naira, serviceFeeKobo } from '@/lib/format';
import { testMode } from '@/lib/mode';
import { buy } from '../../actions';
import { Notices } from '../../notices';
import { InstallPrompt } from '../../pwa';

const MESSAGES: Record<string, string> = {
  out_of_stock: 'Sorry, that plan just sold out at this lodge. Please pick another plan.',
  no_plan: 'That plan is no longer on sale.',
  payment_unavailable: 'We could not reach the payment service. Please try again in a minute.',
};

export default async function LodgePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ e?: string }> }) {
  const { slug } = await params;
  const { e } = await searchParams;
  const lodge = await one<{ id: string; name: string; hotspot_login_url: string | null }>('select id, name, hotspot_login_url from lodges where slug = $1 and active', [slug]);
  if (!lodge) notFound();
  const test = await testMode();
  const plans = await q<{ id: string; name: string; price_kobo: number; duration_label: string; data_label: string | null; speed_label: string | null; devices: number; available: string }>(
    `select p.id, p.name, p.price_kobo, p.duration_label, p.data_label, p.speed_label, p.devices, s.available
       from plans p join ${test ? 'plan_stock_test' : 'plan_stock'} s on s.plan_id = p.id
      where p.lodge_id = $1 and p.active order by p.sort_order, p.price_kobo`, [lodge.id]);
  const fee = serviceFeeKobo();
  return (
    <>
      <section className="hero">
        <img className="mark" src="/logo-white.png" alt="" />
        <p className="eyebrow">Cesspro Networks · {lodge.name}</p>
        <h1>Get online at {lodge.name}.</h1>
        <p className="lead">Pick a plan, pay securely, and your WiFi code appears straight away.</p>
        <div className="actions">
          <a className="btn" href="#plans">See plans</a>
          <a className="btn alt" href={hotspotLoginUrl(lodge.hotspot_login_url)}>I already have a code</a>
        </div>
        <p className="lead" style={{ fontSize: 14, marginTop: 10 }}>Have a code already? That button only works when you are on the {lodge.name} WiFi.</p>
      </section>
      <InstallPrompt />
      <Notices lodgeIds={[lodge.id]} />
      {e && MESSAGES[e] && <div className="note bad">{MESSAGES[e]}</div>}
      <h2 id="plans">Choose your plan</h2>
      <div className="note"><strong>Payment page not loading?</strong> Some bank and wallet pages only open once you are online. Switch on mobile data for a minute to finish paying, or choose USSD if it is offered. Your code will be waiting in My plan.</div>
      {plans.length === 0 && <div className="note warn">No plans are on sale here yet.</div>}
      <div className="grid">
        {plans.map((p) => {
          const inStock = Number(p.available) > 0;
          return (
            <div className="card plan" key={p.id}>
              <div className="name">{p.name}</div>
              <div className="price">{naira(p.price_kobo)}</div>
              {fee > 0 && <div className="muted fee">+ {naira(fee)} service fee · {naira(p.price_kobo + fee)} at checkout</div>}
              <ul className="specs">
                <li><span>Time</span><span>{p.duration_label}</span></li>
                <li><span>Data</span><span>{p.data_label ?? 'Unlimited'}</span></li>
                {p.speed_label && <li><span>Speed</span><span>{p.speed_label}</span></li>}
                <li><span>Devices</span><span>{p.devices}</span></li>
              </ul>
              <form action={buy}>
                <input type="hidden" name="plan" value={p.id} />
                <input type="hidden" name="slug" value={slug} />
                <button disabled={!inStock}>{inStock ? 'Buy' : 'Sold out'}</button>
              </form>
            </div>
          );
        })}
      </div>
      <p className="muted" style={{ marginTop: 18 }}>Not at {lodge.name}? <Link href="/wifi?choose=1">Choose another lodge</Link></p>
    </>
  );
}
