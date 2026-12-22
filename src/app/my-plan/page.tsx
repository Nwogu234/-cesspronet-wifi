import Link from 'next/link';
import { requireCustomer } from '@/lib/auth';
import { naira, when } from '@/lib/format';
import { ordersForCustomer } from '@/lib/orders';
import { testMode } from '@/lib/mode';
import { vapidPublicKey } from '@/lib/push';
import { Notices } from '../notices';
import { PushOptIn } from '../push-optin';
import { one } from '@/lib/db';
import { saveEmailPrefs } from './actions';
import { resendVerify, setEmail } from '../account-actions';

function left(seconds: string | null, bytes: string | null): string | null {
  const parts: string[] = [];
  if (seconds !== null) { const s = Number(seconds); parts.push(s >= 86400 ? `${(s / 86400).toFixed(1)} days` : `${Math.round(s / 360) / 10} hours`); }
  if (bytes !== null) parts.push(`${(Number(bytes) / 1024 ** 3).toFixed(2)} GB`);
  return parts.length ? parts.join(' · ') + ' left' : null;
}

export default async function MyPlan({ searchParams }: { searchParams: Promise<{ emailsaved?: string; email?: string; reset?: string }> }) {
  const sp = await searchParams;
  const customer = await requireCustomer('/my-plan');
  const orders = await ordersForCustomer(customer.id, await testMode());
  const key = vapidPublicKey();
  const lodgeIds = [...new Set(orders.map((o) => o.lodge_id))];
  const prefs = await one<{ email_alerts: boolean; email_promos: boolean; email_verified_at: Date | null }>('select email_alerts, email_promos, email_verified_at from customers where id = $1', [customer.id]);
  return (
    <>
      <h1>My plan</h1>
      <p className="muted">Hello {customer.full_name}. These are the WiFi codes you have bought.</p>
      <Notices lodgeIds={lodgeIds} />
      {key && <PushOptIn publicKey={key} lodge={orders[0]?.lodge_slug} />}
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
                {!o.code_password && <div className="muted">No password. Leave the password box empty.</div>}
                {o.code_state === 'revoked' && <div className="note bad">This code has been cancelled.</div>}
              </>
            ) : (
              <div className="note warn">Paid, but no code was available. {o.status === 'refunded' ? 'This has been refunded.' : 'A refund is on its way.'}</div>
            )}
            <div className="muted">
              Plan allowance: {o.duration_label}{o.data_label ? `, ${o.data_label}` : ''}{o.speed_label ? `, ${o.speed_label}` : ''}, {o.devices} device{o.devices > 1 ? 's' : ''}
              <br />Bought {when(o.paid_at ?? o.created_at)} · {naira(o.amount_kobo)} · Ref {o.reference}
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
        <p className="muted">This page shows what your plan includes, not how much you have used. Your time starts counting on the WiFi itself.</p>
      )}
    </>
  );
}
