'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

export type NavItem = { href: string; label: string; badge?: number; sub?: { href: string; label: string }[] };
export type NavGroup = { title: string; items: NavItem[] };

export function AdminNav({ groups, name, role, logout }: { groups: NavGroup[]; name: string; role: string; logout: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const active = (href: string) => (href === '/admin' ? path === '/admin' : path === href || path.startsWith(href + '/'));
  const current = groups.flatMap((g) => g.items).find((i) => active(i.href));
  return (
    <>
      <div className="admin-topbar">
        <button type="button" className="admin-burger" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span /><span /><span />
        </button>
        <strong>{current?.label ?? 'Admin'}</strong>
      </div>
      {open && <div className="admin-scrim" onClick={() => setOpen(false)} />}
      <aside className={`admin-side${open ? ' open' : ''}`}>
        <Link href="/admin" className="admin-brand"><img src="/logo-white.png" alt="Cesspro Networks" /><span>Admin</span></Link>
        <nav>
          {groups.map((g) => (
            <div className="admin-group" key={g.title}>
              <div className="admin-group-title">{g.title}</div>
              {g.items.map((i) => (
                <div key={i.href}>
                  <Link href={i.href} className={`admin-link${active(i.href) ? ' on' : ''}`}>
                    <span>{i.label}</span>{i.badge ? <span className="admin-badge">{i.badge}</span> : null}
                  </Link>
                  {i.sub && active(i.href) && (
                    <div className="admin-sub">{i.sub.map((s) => <a key={s.href} href={s.href}>{s.label}</a>)}</div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </nav>
        <div className="admin-me">
          <div><strong>{name}</strong><div className="admin-role">{role}</div></div>
          <Link href="/wifi" className="admin-viewsite">View site ↗</Link>
          {logout}
        </div>
      </aside>
    </>
  );
}
