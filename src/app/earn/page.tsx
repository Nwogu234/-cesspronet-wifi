import type { Metadata } from 'next';
import Link from 'next/link';
import { currentCustomer } from '@/lib/auth';
import { naira, when } from '@/lib/format';
import { ambassadorFor, LABOUR_RATE_BP, leadsFor, LEAD_DAYS, pct, SOLAR_RATE_BP, totalsFor, WAIT_DAYS } from '@/lib/ambassadors';
import { siteUrl } from '@/lib/paystack';
import { label } from '@/lib/services';
import { joinAmbassadors, saveBank } from './actions';
import { redeemPoints } from '../my-plan/actions';
import { testMode } from '@/lib/mode';
import { ordersForCustomer } from '@/lib/orders';
import { balance, history, rewards, POINTS_DAYS } from '@/lib/points';

export const metadata: Metadata = {
  title: 'Earn · CessPoints and Cesspro Ambassadors',
  description: 'Earn CessPoints on every WiFi plan and swap them for free WiFi. Students can also earn cash by introducing businesses that need internet, CCTV or solar.',
};

const LEAD_WORDS: Record<string, string> = { new: 'New', contacted: 'Cesspro called them', quoted: 'Quote sent', won: 'Job agreed', lost: 'Did not go ahead' };
const PAY_WORDS: Record<string, string> = { waiting: `Waiting ${WAIT_DAYS} days`, approved: 'Approved, transfer coming', paid: 'Paid to you' };

export default async function Earn({ searchParams }: { searchParams: Promise<{ e?: string; joined?: string; bank?: string; tab?: string; pts?: string }> }) {
  const sp = await searchParams;
  const customer = await currentCustomer();
  // Two different things live here, kept apart on purpose: CessPoints (WiFi buyers, points) and Ambassadors (cash for service introductions).
  const tab = sp.tab === 'cash' || sp.e || sp.joined || sp.bank ? 'cash' : 'points';
  const tabs = (
    <div className="seg" role="tablist" aria-label="Ways to earn">
      <Link href="/earn" role="tab" aria-selected={tab === 'points'} className={tab === 'points' ? 'on' : ''}>CessPoints</Link>
      <Link href="/earn?tab=cash" role="tab" aria-selected={tab === 'cash'} className={tab === 'cash' ? 'on' : ''}>Ambassador cash</Link>
    </div>
  );
  if (tab === 'points') return <><h1 className="page-title">Earn</h1>{tabs}<Points customerId={customer?.id ?? null} message={sp.pts} /></>;
  const me = customer ? await ambassadorFor(customer.id) : null;
  const [leads, totals] = me ? await Promise.all([leadsFor(me.id), totalsFor(me.id)]) : [[], null];
  const link = me ? `${siteUrl()}/r/${me.code}` : '';
  const shareText = me ? `Cesspro Networks installs internet, WiFi, CCTV and solar for hotels, lodges, homes and businesses. Ask them for a quote here: ${link}` : '';

  return (
    <>
      <h1 className="page-title">Earn</h1>
      {tabs}
      <section className="earn-hero cash">
        <p className="earn-k">Cesspro Ambassadors</p>
        <h2>Know a business that needs WiFi, CCTV or solar? Get paid for the introduction.</h2>
        <p>Share your link. When the job is done and paid for, you earn cash, sent to your bank account.</p>
        {!me && <a className="btn light" href="#join">Become an ambassador</a>}
      </section>

      {sp.e && <div className="note bad">{sp.e}</div>}

      {me && (
        <div className="card" id="mine">
          {sp.joined && <div className="note ok">Welcome. You are a Cesspro Ambassador.</div>}
          {me.status === 'paused' && <div className="note warn">Your ambassador account is paused, so new quote requests with your code are not linked to you. Contact Cesspro if you think this is a mistake.</div>}
          <p className="eyebrow">Your code</p>
          <div className="code sm">{me.code}</div>
          <label htmlFor="my-link">Your share link</label>
          <input id="my-link" readOnly value={link} />
          <p style={{ marginTop: 10 }}>
            <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
          </p>
          <p className="muted">People who open your link see the Cesspro quote form with your code filled in. They can also type your code on the form themselves.</p>
          {totals && (
            <div className="grid">
              <div className="card stat"><div className="muted">Waiting</div><div className="price">{naira(totals.waiting)}</div></div>
              <div className="card stat"><div className="muted">Approved</div><div className="price">{naira(totals.approved)}</div></div>
              <div className="card stat"><div className="muted">Paid to you</div><div className="price">{naira(totals.paid)}</div></div>
            </div>
          )}
          <h2>Your introductions</h2>
          {leads.length === 0 && <div className="note">Nothing yet. Share your link with a hotel, lodge, shop, church or family that needs internet, CCTV or solar.</div>}
          {leads.length > 0 && (
            <table><thead><tr><th>Who</th><th>Progress</th><th>Your commission</th></tr></thead><tbody>
              {leads.map((l, i) => (
                <tr key={i}>
                  <td>{l.organisation ?? l.first_name}<br /><span className="muted">{l.services.join(', ') || 'Service not chosen'} · {when(l.created_at)}</span></td>
                  <td>{LEAD_WORDS[l.status] ?? label(l.status)}</td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>{l.commission_kobo ? <>{naira(Number(l.commission_kobo))}<br /><span className="muted">{PAY_WORDS[l.commission_status ?? ''] ?? ''}</span></> : <span className="muted">Not yet</span>}</td>
                </tr>
              ))}
            </tbody></table>
          )}
          <form action={saveBank} id="bank" style={{ marginTop: 18 }}>
            <h2>Where we pay you</h2>
            {sp.bank && <div className="note ok">Saved.</div>}
            <p className="muted">The account name must match your name on this account. We check it before the first transfer.</p>
            <div className="row">
              <div><label htmlFor="b-bank">Bank</label><input id="b-bank" name="bank_name" required defaultValue={me.bank_name ?? ''} placeholder="e.g. OPay, GTBank, Access" /></div>
              <div><label htmlFor="b-num">Account number</label><input id="b-num" name="account_number" required inputMode="numeric" pattern="[0-9]{10}" maxLength={10} defaultValue={me.account_number ?? ''} /></div>
              <div><label htmlFor="b-name">Account name</label><input id="b-name" name="account_name" required defaultValue={me.account_name ?? ''} /></div>
            </div>
            <p><button className="alt sm">Save bank details</button></p>
          </form>
        </div>
      )}

      <h2>What you earn</h2>
      <div className="list-group">
        {[
          ['🌐', 'Internet or WiFi installation', `${pct(LABOUR_RATE_BP)} of the labour fee`, `${naira(40_000_00)} on a ${naira(400_000_00)} labour fee`],
          ['🔌', 'Network cabling and setup', `${pct(LABOUR_RATE_BP)} of the labour fee`, `${naira(20_000_00)} on a ${naira(200_000_00)} labour fee`],
          ['📹', 'CCTV installation', `${pct(LABOUR_RATE_BP)} of the labour fee`, `${naira(15_000_00)} on a ${naira(150_000_00)} labour fee`],
          ['📡', 'Router programming and management', `${pct(LABOUR_RATE_BP)} of the labour fee`, `${naira(5_000_00)} on a ${naira(50_000_00)} setup`],
          ['☀️', 'Solar installation', `${pct(SOLAR_RATE_BP)} of the whole job`, `${naira(75_000_00)} on a ${naira(2_500_000_00)} solar job`],
        ].map(([ico, what, rate, eg]) => (
          <div className="list-row" key={what}>
            <span className="list-ico">{ico}</span>
            <span className="list-txt"><b>{what}</b><small>For example {eg}</small></span>
            <span className="rate">{rate}</span>
          </div>
        ))}
      </div>
      <p className="muted">The examples only show the scale. Cesspro quotes every job itself. Buying materials on their own, without an installation, does not earn commission yet.</p>

      <h2>How it works</h2>
      <ol className="card steps-plain">
        <li><b>Share your link or code</b> with a hotel, lodge, school, church, shop, office or family that needs internet, CCTV or solar.</li>
        <li><b>They ask for a quote</b> on the Cesspro site. Your code is filled in when they use your link.</li>
        <li><b>Cesspro does the rest:</b> calls them, visits, quotes, installs and collects payment. You can follow the progress here.</li>
        <li><b>You get paid</b> by bank transfer, {WAIT_DAYS} days after the customer has paid in full.</li>
      </ol>

      <h2>The rules</h2>
      <ul className="card steps-plain">
        <li>An introduction belongs to the first ambassador whose code came with it, for {LEAD_DAYS} days.</li>
        <li>No commission on your own job, or on a customer Cesspro already had.</li>
        <li>Commission is only paid on money the customer has actually paid. If they are refunded, the commission is cancelled.</li>
        <li>Only Cesspro quotes prices. Please do not promise a price or a discount.</li>
        <li>Cesspro can pause an account that breaks these rules.</li>
        <li>Commission is cash, and separate from CessPoints, which you earn when you buy WiFi plans.</li>
      </ul>

      {!me && (
        <div className="card" id="join">
          <h2 style={{ marginTop: 0 }}>Become an ambassador</h2>
          {customer ? (
            <form action={joinAmbassadors}>
              <p>You will join as <strong>{customer.full_name}</strong>.</p>
              <p><label className="check"><input type="checkbox" name="agree" required />I have read the rules above and agree to them.</label></p>
              <button>Get my code</button>
            </form>
          ) : (
            <>
              <p>You need a Cesspro account. It is the same one you use to buy WiFi.</p>
              <p><Link className="btn" href="/login?next=/earn%23join">Log in</Link> <Link className="btn alt" href="/register?next=/earn%23join">Create an account</Link></p>
            </>
          )}
        </div>
      )}
    </>
  );
}

/** The CessPoints tab: balance, progress to a free plan, swap points, and history. Moved here from My plan. */
async function Points({ customerId, message }: { customerId: string | null; message?: string }) {
  const test = await testMode();
  const offers = await rewards(test);
  const cheapest = offers.length ? Math.min(...offers.map((o) => o.points_cost)) : null;
  const howTo = (
    <>
      <h2>How CessPoints work</h2>
      <div className="list-group">
        <div className="list-row"><span className="list-ico">🛒</span><span className="list-txt"><b>Buy any WiFi plan</b><small>You earn 1 point for every ₦10 of the plan price. A ₦2,500 weekly plan earns 250 points.</small></span></div>
        <div className="list-row"><span className="list-ico">🎁</span><span className="list-txt"><b>Swap points for free WiFi</b><small>{cheapest ? `${cheapest.toLocaleString()} points gets you a free plan.` : 'Free plans appear here when Cesspro offers them.'} The code appears straight away, like a paid one.</small></span></div>
        <div className="list-row"><span className="list-ico">⏳</span><span className="list-txt"><b>Use them within {POINTS_DAYS} days</b><small>Each lot of points lasts {POINTS_DAYS} days from the day you earn it.</small></span></div>
      </div>
    </>
  );
  if (!customerId) {
    return (
      <>
        <section className="earn-hero">
          <p className="earn-k">CessPoints</p>
          <h2>Every plan you buy earns points. Points get you free WiFi.</h2>
          <p>Log in so your points are saved to your account.</p>
          <p className="earn-btns"><Link className="btn light" href="/login?next=/earn">Log in</Link> <Link className="btn ghost-light" href="/register?next=/earn">Create an account</Link></p>
        </section>
        {howTo}
      </>
    );
  }
  const [pts, ptsHistory, orders] = await Promise.all([balance(customerId, test), history(customerId, test), ordersForCustomer(customerId, test)]);
  const pct = cheapest ? Math.min(100, (pts.points / cheapest) * 100) : 0;
  return (
    <>
      <section className="earn-hero" id="points">
        <p className="earn-k">Your CessPoints</p>
        <div className="earn-big">{pts.points.toLocaleString()}</div>
        {cheapest !== null && (
          <>
            <div className="meter light" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
            <p>{pts.points >= cheapest ? 'You have enough for a free plan. Pick one below.' : `${(cheapest - pts.points).toLocaleString()} more points to a free plan, about ${naira((cheapest - pts.points) * 1000)} of WiFi.`}</p>
          </>
        )}
        {pts.next_expiry && <p className="earn-small">{pts.next_expiry_points.toLocaleString()} points run out on {when(pts.next_expiry)}.</p>}
      </section>
      {message && <div className="note warn">{message}</div>}

      {offers.length > 0 && cheapest !== null && pts.points < cheapest && (
        <>
          <h2>Free plans</h2>
          <div className="list-group">
            {offers.map((o) => (
              <div className="list-row" key={o.plan_id}>
                <span className="list-ico">🎁</span>
                <span className="list-txt"><b>{o.plan_name} ({o.duration_label})</b><small>{o.lodge_name}{o.available === 0 ? ' · sold out for now' : ''}</small></span>
                <span className="pts-delta">{o.points_cost.toLocaleString()} pts</span>
              </div>
            ))}
          </div>
        </>
      )}
      {offers.length > 0 && cheapest !== null && pts.points >= cheapest && (
        <>
          <h2>Get a free plan</h2>
          <form action={redeemPoints} className="card">
            <label htmlFor="pts-plan" style={{ marginTop: 0 }}>Choose a plan and lodge</label>
            <select id="pts-plan" name="plan_id" required defaultValue={(offers.find((o) => o.lodge_id === orders[0]?.lodge_id && o.available > 0 && o.points_cost <= pts.points) ?? offers.find((o) => o.available > 0 && o.points_cost <= pts.points))?.plan_id}>
              {offers.map((o) => (
                <option key={o.plan_id} value={o.plan_id} disabled={o.available === 0 || o.points_cost > pts.points}>
                  {o.lodge_name}: {o.plan_name} ({o.duration_label}) for {o.points_cost.toLocaleString()} points{o.available === 0 ? ', sold out' : ''}
                </option>
              ))}
            </select>
            <p className="muted small">A code only works at its own lodge, so pick the one where you will use it.</p>
            <button style={{ width: '100%' }}>Use my points</button>
          </form>
        </>
      )}

      {howTo}

      {ptsHistory.length > 0 && (
        <>
          <h2>History</h2>
          <div className="list-group">
            {ptsHistory.map((h, i) => (
              <div className="list-row" key={i}>
                <span className="list-txt"><b>{h.what}</b><small>{when(h.at)}</small></span>
                <span className={`pts-delta${h.points > 0 ? ' up' : ''}`}>{h.points > 0 ? '+' : ''}{h.points.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="muted center small">Want to earn cash too? <Link href="/earn?tab=cash">Become a Cesspro Ambassador</Link></p>
    </>
  );
}
