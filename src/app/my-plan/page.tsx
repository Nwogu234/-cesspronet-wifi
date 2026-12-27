import Link from 'next/link';
import { requireCustomer } from '@/lib/auth';
import { naira, when } from '@/lib/format';
import { ordersForCustomer } from '@/lib/orders';
import { testMode } from '@/lib/mode';
import { vapidPublicKey } from '@/lib/push';
import { Notices } from '../notices';
import { PushOptIn } from '../push-optin';
import { one } from '@/lib/db';
import { redeemPoints, saveEmailPrefs } from './actions';
import { balance, history, rewards, POINTS_DAYS } from '@/lib/points';
import { changePassword, resendVerify, setEmail } from '../account-actions';

function left(seconds: string | null, bytes: string | null): string | null {
  const parts: string[] = [];
  if (seconds !== null) { const s = Number(seconds); parts.push(s >= 86400 ? `${(s / 86400).toFixed(1)} days` : `${Math.round(s / 360) / 10} hours`); }
  if (bytes !== null) parts.push(`${(Number(bytes) / 1024 ** 3).toFixed(2)} GB`);
  return parts.length ? parts.join(' · ') + ' left' : null;
}

export default async function MyPlan({ searchParams }: { searchParams: Promise<{ emailsaved?: string; email?: string; reset?: string; pw?: string; pts?: string }> }) {
  const sp = await searchParams;
  const customer = await requireCustomer('/my-plan');
  const test = await testMode();
  const orders = await ordersForCustomer(customer.id, test);
  const [pts, ptsHistory, offers] = await Promise.all([balance(customer.id, test), history(customer.id, test), rewards(test)]);
  const cheapest = offers.length ? Math.min(...offers.map((o) => o.points_cost)) : null;
  const key = vapidPublicKey();
  const lodgeIds = [...new Set(orders.map((o) => o.lodge_id))];
  const prefs = await one<{ email_alerts: boolean; email_promos: boolean; email_verified_at: Date | null }>('select email_alerts, email_promos, email_verified_at from customers where id = $1', [customer.id]);
  return (
    <>
      <h1>My plan</h1>
      <p className="muted">Hello {customer.full_name}. These are the WiFi codes you have bought.</p>
      <Notices lodgeIds={lodgeIds} />
      {key && <PushOptIn publicKey={key} lodge={orders[0]?.lodge_slug} />}
      <div className="card" id="points">
        <p className="eyebrow">CessPoints</p>
        <div className="price" style={{ fontVariantNumeric: 'tabular-nums' }}>{pts.points.toLocaleString()} points</div>
        <p className="muted" style={{ marginTop: 4 }}>
          Every plan you buy earns 1 point for each ₦10 of its price. Points last {POINTS_DAYS} days.
          {pts.next_expiry && <> Your next {pts.next_expiry_points.toLocaleString()} points run out on {when(pts.next_expiry)}.</>}
        </p>
        {sp.pts && <div className="note warn">{sp.pts}</div>}
        {cheapest !== null && pts.points < cheapest && (
          <p style={{ margin: '8px 0 0' }}>{(cheapest - pts.points).toLocaleString()} more points to a free day. That is about {naira((cheapest - pts.points) * 1000)} of plans.</p>
        )}
        {cheapest !== null && pts.points >= cheapest && (
          <form action={redeemPoints} className="row" style={{ marginTop: 10, alignItems: 'end' }}>
            <div>
              <label htmlFor="pts-plan">Get a free plan</label>
              <select id="pts-plan" name="plan_id" required defaultValue={offers.find((o) => o.lodge_id === orders[0]?.lodge_id && o.available > 0 && o.points_cost <= pts.points)?.plan_id}>
                {offers.map((o) => (
                  <option key={o.plan_id} value={o.plan_id} disabled={o.available === 0 || o.points_cost > pts.points}>
                    {o.lodge_name}: {o.plan_name} ({o.duration_label}) for {o.points_cost.toLocaleString()} points{o.available === 0 ? ', sold out' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ flex: '0 0 auto' }}><button>Use my points</button></div>
          </form>
        )}
        {cheapest !== null && pts.points >= cheapest && <p className="muted" style={{ fontSize: 14 }}>Pick the lodge where you will use it: a code only works at its own lodge.</p>}
        {ptsHistory.length > 0 && (
          <details style={{ marginTop: 10 }}>
            <summary className="muted">Points history</summary>
            <table><tbody>{ptsHistory.map((h, i) => (
              <tr key={i}><td>{h.what}<br /><span className="muted">{when(h.at)}</span></td><td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{h.points > 0 ? '+' : ''}{h.points.toLocaleString()}</td></tr>
            ))}</tbody></table>
          </details>
        )}
      </div>
      {orders.length === 0 && <div className="card">You have not bought a plan yet. <Link href="/wifi">Buy a plan</Link></div>}
      {orders.map((o) => {
        const live = left(o.time_left_seconds, o.data_left_bytes);
        return (
          <div className="card" key={o.id}>
            <p className="eyebrow">{o.lodge_name}</p><strong style={{ fontSize: '1.15rem' }}>{o.plan_name}</strong>
            {o.status === 'fulfilled' && o.code ? (
              <>
                <div className="code sm">{o.code}</div>
                {o.code_password && <div>Password: <strong>{o.code_password}</strong></div>}
                {o.code_state === 'revoked' && <div className="note bad">This code has been cancelled.</div>}
              </>
            ) : (
              <div className="note warn">Paid, but no code was available. {o.status === 'refunded' ? 'This has been refunded.' : 'A refund is on its way.'}</div>
            )}
            <div className="muted">
              Plan allowance: {o.duration_label}{o.data_label ? `, ${o.data_label}` : ''}{o.speed_label ? `, ${o.speed_label}` : ''}, {o.devices} device{o.devices > 1 ? 's' : ''}
              <br />{o.points_spent > 0 ? <>Got {when(o.paid_at ?? o.created_at)} for {o.points_spent.toLocaleString()} CessPoints</> : <>Bought {when(o.paid_at ?? o.created_at)} · {naira(o.amount_kobo)}</>} · Ref {o.reference}
              {live && <><br /><strong>{live}</strong> (checked {when(o.last_synced_at)})</>}
            </div>
          </div>
        );
      })}
      {sp.reset && <div className="note ok">Your new password is saved. Other phones that were logged in have been logged out.</div>}
      <div className="card" id="email">
        {sp.email && <div className="note">{sp.email}</div>}
        {!customer.email ? (
          <>
            <strong>Add your email</strong>
            <p className="muted" style={{ marginTop: 4 }}>So you can reset your password yourself, and get plan reminders by email.</p>
            <form action={setEmail} className="row"><div><input name="email" type="email" autoComplete="email" required placeholder="you@example.com" /></div><div style={{ flex: '0 0 auto' }}><button>Add email</button></div></form>
          </>
        ) : !prefs?.email_verified_at ? (
          <>
            <strong>Confirm your email</strong>
            <p className="muted" style={{ marginTop: 4 }}>We sent a link to <strong>{customer.email}</strong>. Open it to confirm. Until then we cannot email you a password reset or reminders.</p>
            <form action={resendVerify}><button className="alt sm">Send the link again</button></form>
            <details style={{ marginTop: 12 }}><summary className="muted">Wrong address?</summary>
              <form action={setEmail} className="row" style={{ marginTop: 8 }}><div><input name="email" type="email" required placeholder="you@example.com" /></div><div style={{ flex: '0 0 auto' }}><button className="sm">Change email</button></div></form>
            </details>
          </>
        ) : (
          <form action={saveEmailPrefs}>
            <strong>Emails to {customer.email}</strong> <span className="tag ok">Confirmed</span>
            {sp.emailsaved && <div className="note ok">Saved.</div>}
            <p style={{ margin: '10px 0 0' }}><label className="check"><input type="checkbox" name="email_alerts" defaultChecked={prefs.email_alerts} />Plan reminders and WiFi maintenance</label></p>
            <p style={{ margin: '6px 0 12px' }}><label className="check"><input type="checkbox" name="email_promos" defaultChecked={prefs.email_promos} />Offers and buy-again reminders</label></p>
            <button className="alt sm">Save</button>
          </form>
        )}
      </div>
      {orders.length > 0 && !orders.some((o) => o.last_synced_at) && (
        <div className="note">This page shows what each plan includes. It cannot show how much time or data you have left yet. Your time starts counting on the WiFi itself, from the moment you first log in with the code.</div>
      )}
      <details className="card" id="password" open={Boolean(sp.pw)}>
        <summary><strong>Change password</strong></summary>
        {sp.pw && <div className="note">{sp.pw}</div>}
        <form action={changePassword} style={{ marginTop: 8 }}>
          <label htmlFor="pw-current">Current password</label>
          <input id="pw-current" name="current" type="password" autoComplete="current-password" required />
          <label htmlFor="pw-new">New password</label>
          <input id="pw-new" name="password" type="password" autoComplete="new-password" minLength={6} required />
          <label htmlFor="pw-new2">New password again</label>
          <input id="pw-new2" name="password2" type="password" autoComplete="new-password" minLength={6} required />
          <p><button className="alt sm">Change password</button></p>
        </form>
      </details>
    </>
  );
}
