import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentAdmin, readStep } from '@/lib/auth';
import { one } from '@/lib/db';
import { otpauthUri, totpConfigured } from '@/lib/totp';
import { readShown } from '@/lib/totp-show';
import { totpBegin, totpConfirm } from '../../totp-actions';

export default async function TotpSetup({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  // auth: a Lord admin's setup cookie from the password step, or a signed-in admin turning it on; checked here.
  const step = await readStep('setup');
  const admin = step ? null : await currentAdmin();
  const id = step?.id ?? admin?.id;
  if (!id) redirect('/admin/login');
  const row = await one<{ email: string; totp_on: boolean }>(
    `select coalesce(c.email, a.email) email, a.totp_enabled_at is not null totp_on
       from admins a left join customers c on c.id = a.customer_id where a.id = $1`, [id]);
  const sp = await searchParams;
  if (row?.totp_on) return (
    <div className="card narrow"><h1>Two-step login</h1><p>Two-step login is already on for your login.</p><p><Link href="/admin">Back to admin</Link></p></div>
  );
  if (!totpConfigured()) return (
    <div className="card narrow"><h1>Two-step login</h1><p>Two-step login is not switched on for this site yet.</p></div>
  );
  const shown = await readShown(id);
  return (
    <div className="card narrow">
      <h1>Turn on two-step login</h1>
      {step && <div className="note">Lord admins must use two-step login. Set it up now to open admin.</div>}
      {sp.e && <div className="note bad">{sp.e === 'wait' ? 'Too many wrong tries. Wait 15 minutes, then try again.' : 'One of the two codes was not right. Check both and try again.'}</div>}
      {!shown ? (
        <form action={totpBegin}>
          <p>You will need an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.
            After this, logging in to admin asks for your password and then a 6-digit code from that app.</p>
          <p><button>Start</button></p>
        </form>
      ) : (
        <>
          <h2>1. Add it to your app</h2>
          <p>On your phone, <a href={otpauthUri(shown.secret, row?.email ?? 'admin')}>tap here to add it</a>,
            or in the app choose "Enter a setup key" and type this key (time-based):</p>
          <p><code style={{ wordBreak: 'break-all', fontSize: '1.1em' }}>{shown.secret.replace(/(.{4})/g, '$1 ').trim()}</code></p>
          <h2>2. Save your recovery codes</h2>
          <p>Write these down or save them somewhere safe and private, not in WhatsApp or Slack. Each one logs you in once if you lose your phone.
            They are shown only now.</p>
          <ul style={{ columns: 2, fontFamily: 'monospace' }}>{shown.codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <h2>3. Prove both work</h2>
          <form action={totpConfirm}>
            <label htmlFor="code">The 6-digit code your app shows now</label>
            <input id="code" name="code" autoComplete="one-time-code" required />
            <label htmlFor="recovery">Any one of the recovery codes above</label>
            <input id="recovery" name="recovery" autoComplete="off" required />
            <p><button>Turn on two-step login</button></p>
          </form>
          <form action={totpBegin}><p className="muted">Lost this page's codes? <button className="sm alt">Start again with new ones</button></p></form>
        </>
      )}
    </div>
  );
}
