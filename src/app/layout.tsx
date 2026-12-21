import type { Metadata, Viewport } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import './globals.css';
import { currentCustomer } from '@/lib/auth';
import { SiteFooter, SiteNav } from './site-nav';
import { RegisterSW } from './pwa';

export const metadata: Metadata = {
  title: 'Cesspro Networks', description: 'Internet, networks, CCTV and solar for hotels, lodges, homes and businesses in Nigeria.',
  appleWebApp: { capable: true, title: 'Cesspro WiFi', statusBarStyle: 'default' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#000080' };
export const dynamic = 'force-dynamic';

// Drop the logo at public/logo.png (or logo.svg) and it replaces the wordmark.
const LOGO = ['logo.svg', 'logo.png'].find((f) => fs.existsSync(path.join(process.cwd(), 'public', f))) ?? null;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const customer = await currentCustomer().catch(() => null);
  return (
    <html lang="en">
      <body>
        <SiteNav logo={LOGO} loggedIn={Boolean(customer)} />
        <main>{children}</main>
        <SiteFooter />
        <RegisterSW />
      </body>
    </html>
  );
}
