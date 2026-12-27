import type { Metadata } from 'next';
import Link from 'next/link';
import { currentCustomer } from '@/lib/auth';
import { naira, when } from '@/lib/format';
import { ambassadorFor, LABOUR_RATE_BP, leadsFor, LEAD_DAYS, pct, SOLAR_RATE_BP, totalsFor, WAIT_DAYS } from '@/lib/ambassadors';
import { siteUrl } from '@/lib/paystack';
import { label } from '@/lib/services';
import { joinAmbassadors, saveBank } from './actions';

export const metadata: Metadata = {
  title: 'Earn with Cesspro · Cesspro Ambassadors',
  description: 'Students earn cash by introducing businesses and homes that need internet, networking, CCTV or solar.',
};

const LEAD_WORDS: Record<string, string> = { new: 'New', contacted: 'Cesspro called them', quoted: 'Quote sent', won: 'Job agreed', lost: 'Did not go ahead' };
const PAY_WORDS: Record<string, string> = { waiting: `Waiting ${WAIT_DAYS} days`, approved: 'Approved, transfer coming', paid: 'Paid to you' };

export default async function Earn({ searchParams }: { searchParams: Promise<{ e?: string; joined?: string; bank?: string }> }) {
  const sp = await searchParams;
  const customer = await currentCustomer();
  const me = customer ? await ambassadorFor(customer.id) : null;
  const [leads, totals] = me ? await Promise.all([leadsFor(me.id), totalsFor(me.id)]) : [[], null];
  const link = me ? `${siteUrl()}/r/${me.code}` : '';
  const shareText = me ? `Cesspro Networks installs internet, WiFi, CCTV and solar for hotels, lodges, homes and businesses. Ask them for a quote here: ${link}` : '';

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Cesspro Ambassadors</p>
        <h1>Know a business that needs WiFi, CCTV or solar?<br />Get paid for the introduction.</h1>
        <p className="lead">Share your link. When the job is done and paid for, you earn cash, sent to your bank account.</p>
        {!me && <p><a className="btn" href="#join">Become an ambassador</a></p>}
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
      <table><thead><tr><th>You introduce</th><th>You earn</th><th>For example</th></tr></thead><tbody>
        <tr><td>Internet or WiFi installation</td><td>{pct(LABOUR_RATE_BP)} of the labour fee</td><td>{naira(40_000_00)} on a {naira(400_000_00)} labour fee</td></tr>
        <tr><td>Network cabling and setup</td><td>{pct(LABOUR_RATE_BP)} of the labour fee</td><td>{naira(20_000_00)} on a {naira(200_000_00)} labour fee</td></tr>
        <tr><td>CCTV installation</td><td>{pct(LABOUR_RATE_BP)} of the labour fee</td><td>{naira(15_000_00)} on a {naira(150_000_00)} labour fee</td></tr>
        <tr><td>Router programming and management</td><td>{pct(LABOUR_RATE_BP)} of the labour fee</td><td>{naira(5_000_00)} on a {naira(50_000_00)} setup</td></tr>
        <tr><td>Solar installation</td><td>{pct(SOLAR_RATE_BP)} of the whole job</td><td>{naira(75_000_00)} on a {naira(2_500_000_00)} solar job</td></tr>
      </tbody></table>
      <p className="muted">The examples only show the scale. Cesspro quotes every job itself. Buying materials on their own, without an installation, does not earn commission yet.</p>

      <h2>How it works</h2>
      <ol>
        <li><b>Share your link or code</b> with a hotel, lodge, school, church, shop, office or family that needs internet, CCTV or solar.</li>
        <li><b>They ask for a quote</b> on the Cesspro site. Your code is filled in when they use your link.</li>
        <li><b>Cesspro does the rest:</b> calls them, visits, quotes, installs and collects payment. You can follow the progress here.</li>
        <li><b>You get paid</b> by bank transfer, {WAIT_DAYS} days after the customer has paid in full.</li>
      </ol>

      <h2>The rules</h2>
      <ul>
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
