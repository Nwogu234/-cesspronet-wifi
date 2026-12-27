'use client';
import { useEffect } from 'react';
import { rememberMainLodge } from './lodge-actions';

/** Saves the lodge being looked at as the guest's lodge (and, before their first purchase, as their main lodge). */
export function RememberLodge({ slug, days, loggedIn }: { slug: string; days: number; loggedIn: boolean }) {
  useEffect(() => {
    if (!document.cookie.split('; ').includes(`cw_lodge=${slug}`)) {
      document.cookie = `cw_lodge=${slug}; path=/; max-age=${days * 86400}; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
    }
    if (loggedIn) rememberMainLodge(slug).catch(() => {});
  }, [slug, days, loggedIn]);
  return null;
}

/** "OKC Lodge · Change" line at the top of My WiFi and Earn. */
export function LodgeBar({ name }: { name: string }) {
  return (
    <div className="lodge-bar">
      <span><small>Your lodge</small><b>{name}</b></span>
      <a href="/wifi?choose=1" className="chip">Change lodge</a>
    </div>
  );
}

/** Shown when no lodge is chosen yet: pick one first. */
export function LodgeAsk({ lodges }: { lodges: { name: string; slug: string }[] }) {
  return (
    <section className="lodge-ask">
      <h2>Which lodge are you in?</h2>
      <p className="muted">Pick it once. The app then shows that lodge.</p>
      <div className="list-group">
        {lodges.map((l) => (
          <a key={l.slug} href={`/choose/${l.slug}`} className="list-row">
            <span className="list-ico lodge">{l.name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
            <span className="list-txt"><b>{l.name}</b></span>
          </a>
        ))}
      </div>
    </section>
  );
}
