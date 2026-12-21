import Link from 'next/link';
import { register } from '../actions';

export default async function Register({ searchParams }: { searchParams: Promise<{ e?: string; next?: string; plan?: string }> }) {
  const sp = await searchParams;
  const next = sp.next ?? '/wifi';
  const plan = /^[0-9a-f-]{36}$/.test(sp.plan ?? '') ? sp.plan! : '';
  const keep = `next=${encodeURIComponent(next)}${plan ? `&plan=${plan}` : ''}`;
  return (
    <div className="card narrow">
      <h1>Create your account.</h1>
      <p className="muted">Takes 20 seconds. Your codes and receipts are saved here.</p>
      {sp.e && <div className="note bad">{sp.e}</div>}
      <form action={register}>
        <input type="hidden" name="next" value={next} />
        {plan && <input type="hidden" name="plan" value={plan} />}
        <label htmlFor="name">Full name</label>
        <input id="name" name="name" autoComplete="name" required maxLength={80} />
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="email" autoCapitalize="none" required placeholder="you@example.com" />
        <label htmlFor="phone">Phone number (optional, WhatsApp if you have it)</label>
        <input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="08012345678" />
        <label htmlFor="password">Choose a password</label>
        <input id="password" name="password" type="password" autoComplete="new-password" minLength={6} required />
        <p>
          <label className="check">
            <input type="checkbox" name="consent" required />
            I agree that Cesspro Networks may keep my name, email and phone number to sell me WiFi and send my codes, as explained in the <Link href="/privacy" target="_blank">privacy notice</Link>.
          </label>
        </p>
        <p><button>Create account</button></p>
      </form>
      <p className="muted">Already have an account? <Link href={`/login?${keep}`}>Log in</Link></p>
    </div>
  );
}
