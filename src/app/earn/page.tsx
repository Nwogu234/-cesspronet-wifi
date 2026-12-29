import type { Metadata } from 'next';
import Link from 'next/link';
import { currentCustomer } from '@/lib/auth';
import { naira, when } from '@/lib/format';
import { ambassadorFor, clicksFor, LABOUR_RATE_BP, leadsFor, LEAD_DAYS, pct, SOLAR_RATE_BP, totalsFor, WAIT_DAYS } from '@/lib/ambassadors';
import { siteUrl } from '@/lib/paystack';
import { label } from '@/lib/services';
import { joinAmbassadors, saveBank } from './actions';
import { testMode } from '@/lib/mode';
import { ordersForCustomer } from '@/lib/orders';
import { balance, history, rewards, vouchers, POINTS_DAYS, VOUCHER_MAX_DAYS, VOUCHER_USE_DAYS, type Voucher } from '@/lib/points';
import { activeLodges, chosenLodge, mainLodge } from '@/lib/lodge-choice';
import { LodgeAsk, LodgeBar } from '../remember-lodge';
import { taskState, TASKS, STREAK_DAYS } from '@/lib/tasks';
import { claimTaskAction } from './actions';
import { AppTaskButton } from './app-task';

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
  const [leads, totals, clicks] = me ? await Promise.all([leadsFor(me.id), totalsFor(me.id), clicksFor(me.id)]) : [[], null, 0];
  const link = me ? `${siteUrl()}/r/${me.code}` : '';
  const shareText = me ? `Need internet, WiFi, CCTV or solar? Chat with Cesspro Networks on WhatsApp: ${link}` : '';

  return (
    <>
      <h1 className="page-title">Earn</h1>
      {tabs}
      <section className="earn-hero cash">
        <p className="earn-k">Cesspro Ambassadors</p>
        <h2>Know someone who needs WiFi, CCTV or solar? Get paid.</h2>
        <p>Share your link. Earn cash when the job is paid for.</p>
        {!me && <a className="btn light" href="#join">Become an ambassador</a>}
      </section>

      {sp.e && <div className="note bad">{sp.e}</div>}

      {me && (
        <div className="card" id="mine">
          {sp.joined && <div className="note ok">Welcome. You are a Cesspro Ambassador.</div>}
          {me.status === 'paused' && <div className="note warn">Your ambassador account is paused. Contact Cesspro if this is a mistake.</div>}
          <p className="eyebrow">Your code</p>
          <div className="code sm">{me.code}</div>
          <label htmlFor="my-link">Your link</label>
          <input id="my-link" readOnly value={link} />
          <p className="muted" style={{ marginTop: 6 }}>Opens WhatsApp to Cesspro with your code in the message. Opened {clicks} time{clicks === 1 ? '' : 's'} in 30 days.<br />No WhatsApp? Use <span style={{ userSelect: 'all' }}>{link}?to=form</span></p>
          <p style={{ marginTop: 10 }}>
            <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
          </p>
          {totals && (
            <div className="grid">
              <div className="card stat"><div className="muted">Waiting</div><div className="price">{naira(totals.waiting)}</div></div>
              <div className="card stat"><div className="muted">Approved</div><div className="price">{naira(totals.approved)}</div></div>
              <div className="card stat"><div className="muted">Paid to you</div><div className="price">{naira(totals.paid)}</div></div>
            </div>
          )}
          <h2>Your introductions</h2>
          {leads.length === 0 && <div className="note">Nothing yet. Share your link to start.</div>}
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
            <p className="muted">The account name must match your name here.</p>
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
      <p className="muted">Examples only. Materials bought without installation earn no commission yet.</p>

      <h2>How it works</h2>
      <ol className="card steps-plain">
        <li><b>Share your link or code</b> with anyone who needs internet, CCTV or solar.</li>
        <li><b>They tap it and send the WhatsApp message.</b> Your code is in it. Ask them not to delete it.</li>
        <li><b>Cesspro does the rest:</b> quotes, installs and collects payment.</li>
        <li><b>You get paid</b> by bank transfer, {WAIT_DAYS} days after the customer has paid in full.</li>
      </ol>

      <h2>The rules</h2>
      <ul className="card steps-plain">
        <li>An introduction belongs to the first ambassador whose code came with it, for {LEAD_DAYS} days.</li>
        <li>No commission on your own job, or on a customer Cesspro already had.</li>
        <li>Commission is paid only on money the customer has paid. A refund cancels it.</li>
        <li>Only Cesspro quotes prices. Do not promise a price or discount.</li>
        <li>Cesspro can pause an account that breaks these rules.</li>
        <li>Commission is cash, separate from CessPoints.</li>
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
  // Points are used at the main lodge only (CLEMENCE, 27 Dec); the balance is the same everywhere.
  // The bar shows the lodge being looked at; free plans come from the main lodge, else that lodge.
  const [allOffers, viewing, main] = await Promise.all([rewards(test), chosenLodge(), customerId ? mainLodge(customerId) : Promise.resolve(null)]);
  const shown = viewing ?? main;
  const lodge = main ?? viewing;
  const offers = lodge ? allOffers.filter((o) => o.lodge_id === lodge.id) : allOffers;
  const cheapest = offers.length ? Math.min(...offers.map((o) => o.points_cost)) : null;
  const howTo = (
    <>
      <h2>How CessPoints work</h2>
      <div className="list-group">
        <div className="list-row"><span className="list-ico">🛒</span><span className="list-txt"><b>Buy any WiFi plan</b><small>1 point for every ₦10 you spend.</small></span></div>
        <div className="list-row"><span className="list-ico">🎁</span><span className="list-txt"><b>Add free days to your next plan</b><small>{cheapest ? `${cheapest.toLocaleString()} points = 1 free day, up to ${VOUCHER_MAX_DAYS} with one plan, at your main lodge.` : 'Free days appear here when Cesspro offers them.'}</small></span></div>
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
  const [pts, ptsHistory, mine, tasks] = await Promise.all([balance(customerId, test), history(customerId, test), vouchers(customerId, test), taskState(customerId)]);
  const pct = cheapest ? Math.min(100, (pts.points / cheapest) * 100) : 0;
  return (
    <>
      {shown ? <LodgeBar name={shown.name} /> : <LodgeAsk lodges={await activeLodges()} />}
      {main && viewing && main.id !== viewing.id && <div className="note">Your points work at your main lodge, {main.name}.</div>}
      <section className="earn-hero" id="points">
        <p className="earn-k">Your CessPoints</p>
        <div className="earn-big">{pts.points.toLocaleString()}</div>
        {cheapest !== null && (
          <>
            <div className="meter light" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
            <p>{pts.points >= cheapest ? `Enough for ${Math.min(VOUCHER_MAX_DAYS, Math.floor(pts.points / cheapest))} free day${Math.floor(pts.points / cheapest) > 1 ? 's' : ''} with your next plan.` : `${(cheapest - pts.points).toLocaleString()} more points to a free day, about ${naira((cheapest - pts.points) * 1000)} of WiFi.`}</p>
          </>
        )}
        {pts.next_expiry && <p className="earn-small">{pts.next_expiry_points.toLocaleString()} points run out on {when(pts.next_expiry)}.</p>}
      </section>
      {message && <div className="note warn">{message}</div>}

      {offers.length > 0 && cheapest !== null && (
        <div className="card">
          <b>{pts.points >= cheapest ? 'Add free days when you buy your next plan' : 'Free days come with your next plan'}</b>
          <p className="muted small" style={{ margin: '4px 0 0' }}>{cheapest.toLocaleString()} points = 1 free day, up to {VOUCHER_MAX_DAYS} with one plan. Unlimited, 1 device. Start within {VOUCHER_USE_DAYS} days.</p>
          {main && <p className="small main-lodge" style={{ margin: '6px 0 0' }}>Points work at <b>{main.name}</b> only.</p>}
          {pts.points >= cheapest && <p style={{ margin: '10px 0 0' }}><Link className="btn sm" href={main ? `/l/${main.slug}` : '/wifi'}>Buy a plan</Link></p>}
        </div>
      )}

      {mine.length > 0 && (
        <>
          <h2>My free-day vouchers</h2>
          <div className="list-group">
            {mine.map((v) => <VoucherRow v={v} key={v.id} />)}
          </div>
        </>
      )}

      <h2 id="tasks">Earn more CessPoints</h2>
      {!tasks.unlocked && <p className="muted small">Unlocks after your first plan.</p>}
      <div className="list-group">
        {TASKS.map((t) => {
          const done = tasks.done.includes(t.key);
          return (
            <div className="list-row" key={t.key}>
              <span className="list-ico">{t.icon}</span>
              <span className="list-txt"><b>{t.title}</b><small>{done ? 'Done' : `+${t.points} points. ${t.hint}`}</small></span>
              {done ? <span className="tag ok">✓</span>
                : !tasks.unlocked ? null
                : t.key === 'app' ? <AppTaskButton action={claimTaskAction} points={t.points} />
                : t.key === 'alerts' && !tasks.alertsOn ? <Link className="btn sm alt" href="/my-plan">Turn on</Link>
                : t.key === 'email' && !tasks.emailOk ? <Link className="btn sm alt" href="/profile">{tasks.hasEmail ? 'Confirm' : 'Add email'}</Link>
                : t.key === 'streak' && tasks.streakDays < STREAK_DAYS ? <span className="tag">{Math.min(4, Math.floor(tasks.streakDays / 7))}/4 weeks</span>
                : <form action={claimTaskAction}><input type="hidden" name="task" value={t.key} /><button className="sm">Get {t.points}</button></form>}
            </div>
          );
        })}
      </div>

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

const VOUCHER_WORDS: Record<Voucher['state'], string> = { unused: 'Not started', running: 'In use', finished: 'Finished', expired: 'Expired, not used' };

/** One voucher: lodge, days, state, use-by date, and its codes in the order to use them. */
function VoucherRow({ v }: { v: Voucher }) {
  const live = v.state === 'unused' || v.state === 'running';
  return (
    <details className="list-row code-row" open={v.state === 'unused'}>
      <summary>
        <span className="list-txt"><b>{v.total} free day{v.total > 1 ? 's' : ''} · {v.lodge_name}</b>
          <small>{VOUCHER_WORDS[v.state]}{v.state === 'unused' && v.use_by ? ` · start by ${when(v.use_by)}` : ''}</small></span>
        <span className="code-row-code">{v.days[0]?.code}</span>
      </summary>
      <div className="code-row-body">
        {v.days.map((d, i) => (
          <p key={d.order_id} style={{ margin: '4px 0' }}>
            {v.days.length > 1 && <span className="muted">Day {i + 1}: </span>}
            <b style={{ fontFamily: 'var(--mono, monospace)', letterSpacing: '.08em' }}>{d.code}</b>
            {d.disabled ? <span className="muted"> · switched off</span> : d.first_used_at ? <span className="muted"> · started {when(d.first_used_at)}</span> : null}
          </p>
        ))}
        {live && v.days.length > 1 && <p className="muted small">Use the day 2 code when day 1 ends.</p>}
        <p className="muted small">{v.points.toLocaleString()} CessPoints · got {when(v.created_at)}</p>
        {live && <p><Link className="btn sm" href={`/pay/callback?reference=${encodeURIComponent(v.reference)}`}>Open codes</Link></p>}
      </div>
    </details>
  );
}
