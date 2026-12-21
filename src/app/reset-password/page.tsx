import Link from 'next/link';
import { resetTokenValid } from '@/lib/account';
import { chooseNewPassword } from '../account-actions';

export const metadata = { title: 'New password · Cesspro Networks', robots: { index: false }, referrer: 'no-referrer' };

export default async function ResetPassword({ searchParams }: { searchParams: Promise<{ t?: string; e?: string }> }) {
  const { t, e } = await searchParams;
  const valid = t ? await resetTokenValid(t) : false;
  return (
    <div className="card narrow">
      <h1>Choose a new password.</h1>
      {e && <div className="note bad">{e}</div>}
      {valid ? (
        <form action={chooseNewPassword}>
          <input type="hidden" name="t" value={t} />
          <label htmlFor="password">New password</label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={6} required />
          <label htmlFor="password2">Type it again</label>
          <input id="password2" name="password2" type="password" autoComplete="new-password" minLength={6} required />
          <p><button>Save new password</button></p>
        </form>
      ) : (
        <>
          {!e && <div className="note bad">This link has expired or was already used.</div>}
          <p><Link className="btn" href="/forgot">Get a new link</Link></p>
        </>
      )}
    </div>
  );
}
