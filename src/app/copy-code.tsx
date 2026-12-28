'use client';
import { useState } from 'react';

/** A Copy button for a WiFi code. Falls back to selecting the text where the clipboard is not allowed (some hotspot browsers). */
export function CopyCode({ code, label = 'Copy code', small, ask = 'Copy your code:' }: { code: string; label?: string; small?: boolean; ask?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setDone(true); setTimeout(() => setDone(false), 1800); }
    catch { window.prompt(ask, code); }
  };
  return <button type="button" className={small ? 'alt sm' : 'alt'} onClick={copy} aria-live="polite">{done ? 'Copied' : label}</button>;
}
