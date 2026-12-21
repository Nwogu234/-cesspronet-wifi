import { adminLogin } from '../actions';

export default async function AdminLogin({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="card" style={{ maxWidth: 420, margin: '20px auto' }}>
      <h1>Admin log in</h1>
      {sp.e && <div className="note bad">Wrong email or password.</div>}
      <form action={adminLogin}>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        <p><button>Log in</button></p>
      </form>
    </div>
  );
}
