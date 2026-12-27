import Link from 'next/link';
import { forgotPassword } from '../account-actions';
import { emailConfigured } from '@/lib/email';
import { ContactLinks } from '../contact-links';

export const metadata = { title: 'Forgot password · Cesspro Networks', robots: { index: false } };

export default async function Forgot({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  // Without an email service no reset link can go out, so say so plainly instead of pretending one was sent.
  if (!emailConfigured()) {
    return (
      <div className="card narrow">
        <h1>Forgot your password?</h1>
        <div className="note warn">Password reset by email is not working yet.</div>
        <p>Codes you already bought still work.</p>
        <p>Contact us and tell us the email on your account.</p>
        <ContactLinks subject="Forgot password" />
        <p><Link href="/login">Back to log in</Link></p>
      </div>
    );
  }
  return (
    <div className="card narrow">
      <h1>Forgot your password?</h1>
      {sent ? (
        <>
          <div className="note ok">If that account exists, we have emailed a reset link. It works for 1 hour. Check spam too.</div>
          <p><Link href="/login">Back to log in</Link></p>
        </>
      ) : (
        <>
          <p className="muted">We will email you a link to choose a new password.</p>
          <form action={forgotPassword}>
            <label htmlFor="who">Email or phone number</label>
            <input id="who" name="who" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
            <p><button>Send reset link</button></p>
          </form>
        </>
      )}
    </div>
  );
}
