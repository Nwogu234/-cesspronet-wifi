'use client';
import { useEffect, useState } from 'react';

/** Registers the service worker on every page, so the site can be installed as an app. */
export function RegisterSW() {
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return null;
}

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
const HIDE_KEY = 'cw_install_hidden_until';

/**
 * "Get the app" card. Android and desktop Chrome/Edge: a real Install button. iPhone/iPad Safari: the
 * Add to Home Screen steps. Hidden once installed, inside the app, or for 7 days after "Not now".
 */
export function InstallPrompt() {
  const [mode, setMode] = useState<'none' | 'button' | 'ios' | 'ios-other' | 'done'>('none');
  const [evt, setEvt] = useState<BIP | null>(null);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    if (standalone || Number(localStorage.getItem(HIDE_KEY) ?? 0) > Date.now()) return;
    const ua = navigator.userAgent;
    const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    if (ios) {
      // Only Safari can add to the home screen on older iPhones; other iPhone browsers have it in their share menu on iOS 16.4+.
      setMode(/crios|fxios|edgios|opios/i.test(ua) ? 'ios-other' : 'ios');
      return;
    }
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as BIP); setMode('button'); };
    const onInstalled = () => setMode('done');
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  const hide = () => { localStorage.setItem(HIDE_KEY, String(Date.now() + 7 * 86400_000)); setMode('none'); };
  const install = async () => {
    if (!evt) return;
    await evt.prompt();
    const { outcome } = await evt.userChoice;
    setEvt(null);
    setMode(outcome === 'accepted' ? 'done' : 'none');
  };

  if (mode === 'none') return null;
  if (mode === 'done') return <div className="note ok">Cesspro WiFi is on your home screen. Open it any time to buy a plan or see your code.</div>;
  return (
    <div className="install card">
      <img src="/icon-192.png" alt="" className="install-icon" />
      <div className="install-body">
        <strong>Get the Cesspro WiFi app</strong>
        <div className="muted">Buy plans in two taps, keep your codes, and get a reminder before your plan runs out. Free, no app store needed.</div>
        {mode === 'ios' && (
          <ol className="install-steps">
            <li>Tap the <strong>Share</strong> button <svg aria-hidden width="16" height="18" viewBox="0 0 16 20" style={{ verticalAlign: -3 }}><path d="M8 1v12M4 5l4-4 4 4" fill="none" stroke="#0071e3" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /><path d="M5 8H2v11h12V8h-3" fill="none" stroke="#0071e3" strokeWidth="1.8" strokeLinejoin="round" /></svg> in Safari.</li>
            <li>Choose <strong>Add to Home Screen</strong>.</li>
            <li>Tap <strong>Add</strong>.</li>
          </ol>
        )}
        {mode === 'ios-other' && <p className="muted" style={{ margin: '8px 0 0' }}>Open this page in <strong>Safari</strong>, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>}
        <div className="install-actions">
          {mode === 'button' && <button onClick={install}>Install app</button>}
          <button className="alt sm" onClick={hide}>Not now</button>
        </div>
      </div>
    </div>
  );
}
