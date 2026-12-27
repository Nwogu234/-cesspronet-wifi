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
          <p className="muted">Thank you. Plan reminders will come by email.</p>
          <p><Link className="btn" href="/my-plan">Go to My WiFi</Link></p>
        </>
      ) : (
        <>
          <h1>This link did not work.</h1>
          <p className="muted">It may be old or already used. Send a new one from your Profile.</p>
          <p><Link className="btn" href="/profile">Go to Profile</Link></p>
        </>
      )}
    </div>
  );
}
