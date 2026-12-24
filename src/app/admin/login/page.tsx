import { adminLogin } from '../actions';

export default async function AdminLogin({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="card narrow">
      <h1>Admin log in</h1>
      {sp.e && <div className="note bad">{
        sp.e === 'wait' ? 'Too many wrong tries. Wait 15 minutes, then try again.'
        : sp.e === 'short' ? 'Your password is right, but admin needs a password of at least 10 characters. Change it on your My plan page (Change password), then log in here.'
        : 'Wrong email, phone or password.'}</div>}
      <form action={adminLogin}>
        <label htmlFor="email">Email or phone</label>
        <input id="email" name="email" autoComplete="username" required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        <p><button>Log in</button></p>
        <p className="muted">If a Lord admin gave your WiFi account admin access, use the same email or phone and password.</p>
      </form>
    </div>
  );
}
