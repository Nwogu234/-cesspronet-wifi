import type { Metadata } from 'next';
import Link from 'next/link';
import { requireCustomer } from '@/lib/auth';
import { one } from '@/lib/db';
import { prettyPhone, telHref, contactDetails } from '@/lib/contact';
import { vapidPublicKey } from '@/lib/push';
import { PushOptIn } from '../push-optin';
import { mainLodge, mainLodgeLocked } from '@/lib/lodge-choice';
import { saveEmailPrefs } from '../my-plan/actions';
import { changePassword, resendVerify, setEmail } from '../account-actions';

export const metadata: Metadata = { title: 'Profile · Cesspro WiFi' };

export default async function Profile({ searchParams }: { searchParams: Promise<{ emailsaved?: string; email?: string; reset?: string; pw?: string }> }) {
  const sp = await searchParams;
  const customer = await requireCustomer('/profile');
  const prefs = await one<{ email_alerts: boolean; email_promos: boolean; email_verified_at: Date | null; created_at: Date }>(
    'select email_alerts, email_promos, email_verified_at, created_at from customers where id = $1', [customer.id]);
  const [main, locked] = await Promise.all([mainLodge(customer.id), mainLodgeLocked(customer.id)]);
  const key = vapidPublicKey();
  const contact = contactDetails();
  const initials = customer.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  return (
    <>
      <section className="profile-head">
        <div className="profile-avatar" aria-hidden="true">{initials}</div>
        <h1>{customer.full_name}</h1>
        <p className="muted">{[customer.email, customer.phone && prettyPhone(customer.phone)].filter(Boolean).join(' · ')}</p>
        {prefs && <p className="muted small">Member since {new Date(prefs.created_at).toLocaleDateString('en-NG', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })}</p>}
      </section>
      {sp.reset && <div className="note ok">New password saved. Other phones were logged out.</div>}

      <h2 className="group-title">Account</h2>
      <div className="card group lodge-main">
        <span><small className="muted">Main lodge</small><b>{main?.name ?? 'Not chosen yet'}</b></span>
        {main && locked ? <small className="muted">Your points work here. Ask us to change it.</small>
          : <Link href="/wifi?choose=1" className="chip">{main ? 'Change' : 'Choose'}</Link>}
      </div>
      <div className="card group" id="email">
        {sp.email && <div className="note">{sp.email}</div>}
        {!customer.email ? (
          <>
            <b>Add your email</b>
            <p className="muted small">For password resets and plan reminders.</p>
            <form action={setEmail} className="row"><div><input name="email" type="email" autoComplete="email" required placeholder="you@example.com" aria-label="Email" /></div><div style={{ flex: '0 0 auto' }}><button>Add email</button></div></form>
          </>
        ) : !prefs?.email_verified_at ? (
          <>
            <b>Confirm your email</b>
            <p className="muted small">We sent a link to <b>{customer.email}</b>. Open it to confirm.</p>
            <form action={resendVerify}><button className="alt sm">Send the link again</button></form>
            <details style={{ marginTop: 12 }}><summary className="muted">Wrong address?</summary>
              <form action={setEmail} className="row" style={{ marginTop: 8 }}><div><input name="email" type="email" required placeholder="you@example.com" aria-label="New email" /></div><div style={{ flex: '0 0 auto' }}><button className="sm">Change email</button></div></form>
            </details>
          </>
        ) : (
          <form action={saveEmailPrefs}>
            <b>Emails to {customer.email}</b> <span className="tag ok">Confirmed</span>
            {sp.emailsaved && <div className="note ok">Saved.</div>}
            <p style={{ margin: '10px 0 0' }}><label className="check"><input type="checkbox" name="email_alerts" defaultChecked={prefs.email_alerts} />Plan reminders and WiFi maintenance</label></p>
            <p style={{ margin: '6px 0 12px' }}><label className="check"><input type="checkbox" name="email_promos" defaultChecked={prefs.email_promos} />Offers and buy-again reminders</label></p>
            <button className="alt sm">Save</button>
          </form>
        )}
      </div>
      <details className="card group" id="password" open={Boolean(sp.pw)}>
        <summary><b>Change password</b></summary>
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

      {key && <><h2 className="group-title">Alerts</h2><PushOptIn publicKey={key} compact manage /></>}

      <h2 className="group-title">More</h2>
      <div className="list-group">
        <Link href="/my-plan" className="list-row"><span className="list-ico">🎫</span><span className="list-txt"><b>My WiFi codes</b><small>Every code and receipt</small></span></Link>
        <Link href="/earn" className="list-row"><span className="list-ico">★</span><span className="list-txt"><b>CessPoints</b><small>Your points and free days</small></span></Link>
        <Link href="/earn?tab=cash" className="list-row"><span className="list-ico">💼</span><span className="list-txt"><b>Ambassador cash</b><small>Earn by introducing businesses</small></span></Link>
        <Link href="/how-it-works" className="list-row"><span className="list-ico">📖</span><span className="list-txt"><b>How it works</b><small>Buying, connecting, lost codes</small></span></Link>
        <Link href="/help" className="list-row"><span className="list-ico">🛟</span><span className="list-txt"><b>Help</b><small>Payment problems and refunds</small></span></Link>
        <Link href="/privacy" className="list-row"><span className="list-ico">🔒</span><span className="list-txt"><b>Privacy</b><small>What we keep and why</small></span></Link>
        <Link href="/" className="list-row"><span className="list-ico">🏢</span><span className="list-txt"><b>Cesspro Networks</b><small>Internet, CCTV and solar installs</small></span></Link>
      </div>

      {(contact.email || contact.phones.length > 0) && (
        <>
          <h2 className="group-title">Contact us</h2>
          <div className="list-group">
            {contact.phones.map((p) => <a key={p} href={telHref(p)} className="list-row"><span className="list-ico">📞</span><span className="list-txt"><b>{prettyPhone(p)}</b><small>Call us</small></span></a>)}
            {contact.email && <a href={`mailto:${contact.email}`} className="list-row"><span className="list-ico">✉️</span><span className="list-txt"><b>{contact.email}</b><small>Email us</small></span></a>}
          </div>
        </>
      )}

      {/* A plain link, not <Link>: Next.js prefetches <Link>s, and prefetching /logout signs the customer out. */}
      <p className="center" style={{ marginTop: 26 }}><a className="btn danger-btn" href="/logout">Log out</a></p>
    </>
  );
}
