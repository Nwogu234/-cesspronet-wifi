'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

export type Tab = { href: string; label: string; badge?: number };
export type Section = { key: string; label: string; icon: IconName; tabs: Tab[] };

type IconName = 'home' | 'router' | 'code' | 'sales' | 'user' | 'message' | 'tools' | 'settings' | 'more';
const PATHS: Record<IconName, string> = {
  home: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h5v-6h3v6h5V9.5',
  router: 'M4 14h16v6H4zM8 17h.01M12 17h.01M8.5 10.5a5 5 0 0 1 7 0M6 8a8.5 8.5 0 0 1 12 0',
  code: 'M4 7h16v10H4zM8 11h2M12 11h4M8 14h8',
  sales: 'M4 19V5M4 19h16M8 15v-4M12 15V8M16 15v-6',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
  message: 'M4 5h16v11H9l-5 4z',
  tools: 'M14.5 6.5a4 4 0 0 1-5 5L5 16l3 3 4.5-4.5a4 4 0 0 1 5-5l-2.5-.5-.5-2.5z',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};
function Icon({ name }: { name: IconName }) {
  return <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}

const isOn = (path: string, href: string) => (href === '/admin' ? path === '/admin' : path === href || path.startsWith(href + '/'));
const badgeOf = (s: Section) => s.tabs.reduce((n, t) => n + (t.badge ?? 0), 0);
export const currentSection = (sections: Section[], path: string) =>
  sections.find((s) => s.tabs.some((t) => isOn(path, t.href)));

/** The menu: a short sidebar on computers, a bottom bar plus a "More" drawer on phones. */
export function AdminNav({ sections, name, role, footer }: { sections: Section[]; name: string; role: string; footer: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  // Escape closes the More drawer, as people expect from any pop-out menu.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  const here = currentSection(sections, path);
  const tab = here?.tabs.find((t) => isOn(path, t.href));
  // The four things Paschal opens most sit on the phone's bottom bar; the rest (Sales included) are under More.
  const bottom = ['home', 'routers', 'users', 'codes'].map((k) => sections.find((s) => s.key === k)).filter(Boolean) as Section[];
  const inMore = !!here && !bottom.includes(here);

  return (
    <>
      <a href="#admin-content" className="skip-link">Skip to content</a>
      <div className="admin-topbar">
        <Link href="/admin" className="admin-topbrand" aria-label="Dashboard home"><img src="/logo-white.png" alt="" /></Link>
        <strong>{tab && here && here.tabs.length > 1 && path === tab.href && tab.label !== here.label ? `${here.label} · ${tab.label}` : here?.label ?? 'Admin'}</strong>
      </div>

      {open && <div className="admin-scrim" onClick={() => setOpen(false)} />}
      <aside className={`admin-side${open ? ' open' : ''}`} aria-label="Admin menu">
        <Link href="/admin" className="admin-brand"><img src="/logo-white.png" alt="Cesspro Networks" /><span>Admin</span></Link>
        <nav>
          {sections.map((s) => {
            const n = badgeOf(s);
            return (
              <Link key={s.key} href={s.tabs[0].href} className={`admin-link${here === s ? ' on' : ''}`} aria-current={here === s ? 'page' : undefined}>
                <Icon name={s.icon} /><span className="admin-link-label">{s.label}</span>{n ? <span className="admin-badge">{n}</span> : null}
              </Link>
            );
          })}
        </nav>
        <div className="admin-me">
          <div><strong>{name}</strong><div className="admin-role">{role}</div></div>
          {footer}
        </div>
      </aside>

      <nav className="admin-bottom" aria-label="Main sections">
        {bottom.map((s) => {
          const n = badgeOf(s);
          return (
            <Link key={s.key} href={s.tabs[0].href} className={here === s ? 'on' : ''} aria-current={here === s ? 'page' : undefined}>
              <span className="admin-bottom-icon"><Icon name={s.icon} />{n ? <span className="admin-dot" aria-label={`${n} need attention`} /> : null}</span>
              {s.label}
            </Link>
          );
        })}
        <button type="button" className={inMore || open ? 'on' : ''} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="admin-bottom-icon"><Icon name="more" />{sections.filter((s) => !bottom.includes(s)).some((s) => badgeOf(s)) ? <span className="admin-dot" /> : null}</span>
          More
        </button>
      </nav>
    </>
  );
}

/** The row of tabs at the top of a section, for example Codes: Stock, Upload, Plans, To switch off. */
export function SectionTabs({ sections }: { sections: Section[] }) {
  const path = usePathname();
  const here = currentSection(sections, path);
  // Only on a section's own pages, not on pages inside them such as one router's page.
  if (!here || here.tabs.length < 2 || !here.tabs.some((t) => t.href === path)) return null;
  return (
    <div className="section-tabs" role="tablist" aria-label={here.label}>
      {here.tabs.map((t) => (
        <Link key={t.href} href={t.href} role="tab" aria-selected={isOn(path, t.href)} className={isOn(path, t.href) ? 'on' : ''}>
          {t.label}{t.badge ? <span className="admin-badge">{t.badge}</span> : null}
        </Link>
      ))}
    </div>
  );
}
