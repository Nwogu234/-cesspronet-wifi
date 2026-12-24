import Link from 'next/link';
import { login } from '../actions';

export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string; next?: string; plan?: string }> }) {
  const sp = await searchParams;
  const next = sp.next ?? '/wifi';
  const plan = /^[0-9a-f-]{36}$/.test(sp.plan ?? '') ? sp.plan! : '';
  const keep = `next=${encodeURIComponent(next)}${plan ? `&plan=${plan}` : ''}`;
  return (
    <div className="card narrow">
      <h1>Welcome back.</h1>
      {sp.e && <div className="note bad">{sp.e === 'wait' ? 'Too many wrong tries. Wait 15 minutes, then try again.' : 'That email or phone number and password do not match. Please try again.'}</div>}
      <form action={login}>
        <input type="hidden" name="next" value={next} />
        {plan && <input type="hidden" name="plan" value={plan} />}
        <label htmlFor="who">Email or phone number</label>
        <input id="who" name="who" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        <p><button>Log in</button></p>
      </form>
      <p style={{ textAlign: 'center', margin: '18px 0 6px' }}><Link className="btn alt" href={`/register?${keep}`}>New here? Create an account</Link></p>
      <p className="muted"><Link href="/forgot">Forgot your password?</Link></p>
      <p className="muted">Cesspro staff? <Link href="/admin/login">Admin log in</Link></p>
    </div>
  );
}
