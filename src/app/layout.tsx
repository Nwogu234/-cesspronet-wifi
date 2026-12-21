import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';
import { currentCustomer } from '@/lib/auth';
import { paymentMode } from '@/lib/paystack';

export const metadata: Metadata = { title: 'CessproNet WiFi', description: 'Buy WiFi plans for CessproNet lodges' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const customer = await currentCustomer().catch(() => null);
  return (
    <html lang="en">
      <body>
        {paymentMode() === 'fake' && <div className="fake">TEST MODE: payments are pretend. No money is taken.</div>}
        <header className="top">
          <div className="in">
            <Link href="/" className="brand">CessproNet WiFi</Link>
            <nav>
              <Link href="/">Buy a plan</Link>
              <Link href="/my-plan">My plan</Link>
              <Link href="/help">Help</Link>
              {customer ? <a href="/logout">Log out</a> : <Link href="/login">Log in</Link>}
            </nav>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
