import type { Metadata, Viewport } from 'next';
import fs from 'node:fs';
import path from 'node:path';
import './globals.css';
import { currentCustomer } from '@/lib/auth';
import { testMode } from '@/lib/mode';
import { SiteFooter, SiteNav } from './site-nav';
import { AppTop, Chrome } from './app-shell';
import { RegisterSW } from './pwa';
import { contactDetails } from '@/lib/contact';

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
        {(await testMode().catch(() => false)) && <div className="test-strip">TEST MODE (your staff login only): test codes and test payments</div>}
        <Chrome
          app={<AppTop logo={LOGO} name={customer?.full_name ?? null} />}
          company={<SiteNav logo={LOGO} loggedIn={Boolean(customer)} />}
          footer={<SiteFooter contact={contactDetails()} />}
        >{children}</Chrome>
        <RegisterSW />
      </body>
    </html>
  );
}
