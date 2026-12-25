import { redirect } from 'next/navigation';
import { readStep } from '@/lib/auth';
import { totpVerify } from '../../totp-actions';

export default async function TwoStep({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  // auth: the password step's short cookie (purpose 'code'), checked here; it gives no access to /admin by itself.
  if (!(await readStep('code'))) redirect('/admin/login');
  const sp = await searchParams;
  return (
    <div className="card narrow">
      <h1>Two-step login</h1>
      {sp.e && <div className="note bad">{sp.e === 'wait' ? 'Too many wrong tries. Wait 15 minutes, then try again.' : 'That code is not right, or it was already used. Try the newest code.'}</div>}
      <form action={totpVerify}>
        <label htmlFor="code">The 6-digit code from your authenticator app</label>
        <input id="code" name="code" autoComplete="one-time-code" inputMode="text" required autoFocus />
        <p><button>Continue</button></p>
        <p className="muted">Lost your phone? Type one of your recovery codes in the same box instead. Each one works once.
          If you have none left, another Lord admin can reset two-step login for you on the Team page.</p>
      </form>
    </div>
  );
}
