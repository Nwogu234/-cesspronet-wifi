import Link from 'next/link';
import { verifyEmailToken } from '@/lib/account';

export const metadata = { title: 'Confirm email · Cesspro Networks', robots: { index: false } };

export default async function VerifyEmail({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const ok = t ? await verifyEmailToken(t) : null;
  return (
    <div className="card narrow">
      {ok ? (
        <>
          <h1>Email confirmed.</h1>
          <p className="muted">Thank you. You can now reset your password by email, and we will email you before your plan runs out.</p>
          <p><Link className="btn" href="/my-plan">Go to My plan</Link></p>
        </>
      ) : (
        <>
          <h1>This link did not work.</h1>
          <p className="muted">It may be old, already used, or for an email you have since changed. Log in and press &quot;Send the link again&quot; on My plan.</p>
          <p><Link className="btn" href="/my-plan">Go to My plan</Link></p>
        </>
      )}
    </div>
  );
}
