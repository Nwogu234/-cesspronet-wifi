'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Pages that belong to the WiFi app: they get the app header and the tab bar instead of the company menu. */
export function isAppPath(path: string): boolean {
  return path === '/wifi' || path === '/my-plan' || path === '/earn' || path === '/profile' || path === '/login' || path === '/register'
    || path === '/forgot' || path === '/reset-password' || path === '/verify-email' || path === '/how-it-works' || path === '/help'
    || path.startsWith('/l/') || path.startsWith('/pay/');
}

type Tab = { href: string; label: string; match: (p: string) => boolean; icon: React.ReactNode };

const I = (d: React.ReactNode) => <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true">{d}</svg>;
const TABS: Tab[] = [
  { href: '/wifi', label: 'Plans', match: (p) => p === '/wifi' || p.startsWith('/l/') || p.startsWith('/pay/'),
    icon: I(<><path d="M2.5 9a14 14 0 0 1 19 0" /><path d="M5.5 12.5a9.5 9.5 0 0 1 13 0" /><path d="M8.7 16a5 5 0 0 1 6.6 0" /><circle cx="12" cy="19.3" r="1.1" fill="currentColor" stroke="none" /></>) },
  { href: '/my-plan', label: 'My WiFi', match: (p) => p === '/my-plan',
    icon: I(<><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v1.8a2.2 2.2 0 0 0 0 4.4v1.8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 15.5v-1.8a2.2 2.2 0 0 0 0-4.4z" /><path d="M14.5 5.5v13" strokeDasharray="1.6 2" /></>) },
  { href: '/earn', label: 'Earn', match: (p) => p === '/earn',
    icon: I(<><path d="M12 3.5l2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z" /></>) },
  { href: '/profile', label: 'Profile', match: (p) => p === '/profile' || p === '/login' || p === '/register' || p === '/forgot' || p === '/reset-password',
    icon: I(<><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></>) },
];

/** The app's top bar: logo on the left, the tabs on computers, and a round profile button (initials once logged in). */
export function AppTop({ logo, name }: { logo: string | null; name: string | null }) {
  const path = usePathname();
  const initials = name ? name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') : null;
  return (
    <header className="app-top">
      <div className="in">
        <Link href="/wifi" className="brand" aria-label="Cesspro WiFi home">
          {logo ? <img src={`/${logo}`} alt="Cesspro Networks" /> : <><span className="dot" />Cesspro</>}
        </Link>
        <nav className="app-toptabs" aria-label="Main">
          {TABS.slice(0, 3).map((t) => <Link key={t.href} href={t.href} className={t.match(path) ? 'on' : ''} aria-current={t.match(path) ? 'page' : undefined}>{t.label}</Link>)}
        </nav>
        <Link href="/profile" className={`app-avatar${initials ? '' : ' out'}`} aria-label={name ? `Your profile, ${name}` : 'Log in'}>
          {initials ?? <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>}
        </Link>
      </div>
    </header>
  );
}

/** The bottom tab bar on phones, like a native app. */
export function AppTabs() {
  const path = usePathname();
  return (
    <nav className="app-tabs" aria-label="Main">
      {TABS.map((t) => {
        const on = t.match(path);
        return (
          <Link key={t.href} href={t.href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>
            {t.icon}<span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Wraps the page so app pages get the app chrome and company pages keep the company menu. */
export function Chrome({ app, company, footer, children }: { app: React.ReactNode; company: React.ReactNode; footer: React.ReactNode; children: React.ReactNode }) {
  const isApp = isAppPath(usePathname());
  return (
    <>
      {isApp ? app : company}
      <main className={isApp ? 'app-main' : undefined}>{children}</main>
      {isApp ? <AppTabs /> : footer}
    </>
  );
}
