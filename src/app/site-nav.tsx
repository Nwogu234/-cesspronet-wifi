'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { prettyPhone, telHref, type Contact } from '@/lib/contact';

type Item = { href: string; label: string };

/** The company site (home page) and the WiFi shop share one header. The WiFi links only show inside the shop,
 *  which guests reach from the hotspot login page's "Buy a WiFi plan" button. */
export function SiteNav({ logo, loggedIn }: { logo: string | null; loggedIn: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const home = path === '/';
  const items: Item[] = home
    ? [
        { href: '#services', label: 'Services' },
        { href: '#hotels', label: 'Hotels and lodges' },
        { href: '#sourcing', label: 'Sourcing' },
        { href: '#how', label: 'How we work' },
        loggedIn ? { href: '/my-plan', label: 'My account' } : { href: '/login', label: 'Log in' },
        { href: '#quote', label: 'Get a quote' },
      ]
    : [
        { href: '/wifi', label: 'Plans' },
        { href: '/my-plan', label: 'My plan' },
        { href: '/how-it-works', label: 'How it works' },
        loggedIn ? { href: '/logout', label: 'Log out' } : { href: '/login', label: 'Log in' },
      ];
  return (
    <header className={`top${open ? ' open' : ''}`}>
      <div className="in">
        <Link href={home ? '/' : '/wifi'} className="brand">
          {logo ? <img src={`/${logo}`} alt="Cesspro Networks" /> : <><span className="dot" />Cesspro Networks</>}
        </Link>
        <nav id="site-menu" className="menu">
          {items.map((i) =>
            // Log out must be a plain link: Next.js prefetches <Link>s it can see, and prefetching /logout signs the customer out.
            i.href.startsWith('/') && i.href !== '/logout' ? <Link key={i.href} href={i.href} onClick={() => setOpen(false)}>{i.label}</Link>
              : <a key={i.href} href={i.href} onClick={() => setOpen(false)}>{i.label}</a>)}
        </nav>
        <button type="button" className="burger" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen(!open)}>
          <span /><span />
        </button>
      </div>
    </header>
  );
}

export function SiteFooter({ contact }: { contact: Contact }) {
  const home = usePathname() === '/';
  return (
    <footer className="foot">
      © {new Date().getFullYear()} Cesspro Networks · <Link href="/privacy">Privacy</Link>
      {home ? <> · <a href="#quote">Get a quote</a></> : <> · <Link href="/how-it-works">How it works</Link> · <Link href="/help">Help</Link> · <Link href="/">Cesspro Networks</Link></>}
      {(contact.email || contact.phones.length > 0) && (
        <div style={{ marginTop: 6 }}>
          Contact us:{contact.email && <> <a href={`mailto:${contact.email}`}>{contact.email}</a></>}
          {contact.phones.map((p) => <span key={p}> · <a href={telHref(p)}>{prettyPhone(p)}</a></span>)}
        </div>
      )}
    </footer>
  );
}
