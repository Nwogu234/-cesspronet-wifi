import type { Metadata, Viewport } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import Link from 'next/link';
import './globals.css';
import { currentCustomer } from '@/lib/auth';
import { paymentMode } from '@/lib/paystack';

export const metadata: Metadata = { title: 'Cesspro Networks WiFi', description: 'Fast WiFi at your lodge. Buy a plan in under a minute.' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#000080' };
export const dynamic = 'force-dynamic';

// Drop the logo at public/logo.png (or logo.svg) and it replaces the wordmark.
const LOGO = ['logo.svg', 'logo.png'].find((f) => fs.existsSync(path.join(process.cwd(), 'public', f)));

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const customer = await currentCustomer().catch(() => null);
  return (
    <html lang="en">
      <body>
        {paymentMode() === 'fake' && <div className="fake">Test mode · payments are pretend · no money is taken</div>}
        <header className="top">
          <div className="in">
            <Link href="/" className="brand">
              {LOGO ? <img src={`/${LOGO}`} alt="Cesspro Networks" /> : <><span className="dot" />Cesspro Networks</>}
            </Link>
            <nav>
              <Link href="/">Plans</Link>
              <Link href="/my-plan">My plan</Link>
              <Link href="/how-it-works">How it works</Link>
              <Link href="/services">Services</Link>
              {customer ? <a href="/logout">Log out</a> : <Link href="/login">Log in</Link>}
            </nav>
          </div>
        </header>
        <main>{children}</main>
        <footer className="foot">© {new Date().getFullYear()} Cesspro Networks · <Link href="/privacy">Privacy</Link> · <Link href="/how-it-works">How it works</Link> · <Link href="/help">Help</Link> · <Link href="/services">Our services</Link></footer>
      </body>
    </html>
  );
}
