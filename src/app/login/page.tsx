import Link from 'next/link';
import { login } from '../actions';

export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string; next?: string }> }) {
  const sp = await searchParams;
  const next = sp.next ?? '/';
  return (
    <div className="card" style={{ maxWidth: 420, margin: '20px auto' }}>
      <h1>Log in</h1>
      {sp.e && <div className="note bad">Wrong phone number or password.</div>}
      <form action={login}>
        <input type="hidden" name="next" value={next} />
        <label htmlFor="phone">Phone number</label>
        <input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="08012345678" required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        <p><button>Log in</button></p>
      </form>
      <p className="muted">New here? <Link href={`/register?next=${encodeURIComponent(next)}`}>Create an account</Link></p>
      <p className="muted">Forgot your password? Message support from the <Link href="/help">Help page</Link>.</p>
    </div>
  );
}
