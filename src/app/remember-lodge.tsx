'use client';
import { useEffect } from 'react';

/** Saves the lodge being looked at as the guest's lodge, so My WiFi and Earn show that lodge too. */
export function RememberLodge({ slug, days }: { slug: string; days: number }) {
  useEffect(() => {
    if (!document.cookie.split('; ').includes(`cw_lodge=${slug}`)) {
      document.cookie = `cw_lodge=${slug}; path=/; max-age=${days * 86400}; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
    }
  }, [slug, days]);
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
