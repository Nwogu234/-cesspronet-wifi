import Link from 'next/link';
import { forgotPassword } from '../account-actions';

export const metadata = { title: 'Forgot password · Cesspro Networks', robots: { index: false } };

export default async function Forgot({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  const wa = (process.env.SUPPORT_WHATSAPP ?? '').replace(/\D/g, '');
  const support = wa
    ? <a href={`https://wa.me/${wa}?text=${encodeURIComponent('Hello, I forgot my Cesspro WiFi password. My phone number on the account is: ')}`}>message us on WhatsApp</a>
    : <Link href="/help">contact us</Link>;
  return (
    <div className="card narrow">
      <h1>Forgot your password?</h1>
      {sent ? (
        <>
          <div className="note ok">If that account has a confirmed email address, a reset link is on its way. It works for 1 hour. Check your spam folder too.</div>
          <p className="muted">No email on your account, or never confirmed it? Please {support}. We will check it is you and send you a reset link.</p>
          <p><Link href="/login">Back to log in</Link></p>
        </>
      ) : (
        <>
          <p className="muted">Enter the phone number or email on your account. We will email you a link to choose a new password.</p>
          <form action={forgotPassword}>
            <label htmlFor="who">Phone number or email</label>
            <input id="who" name="who" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
            <p><button>Send reset link</button></p>
          </form>
          <p className="muted">Signed up with only a phone number? Please {support}. We will check it is you and send you a reset link.</p>
        </>
      )}
    </div>
  );
}
