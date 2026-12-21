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
 * "Get the app" card. Android and desktop Chrome/Edge: a real Install button. iPhone/iPad Safari: an Install
 * button that points at Safari's Share button and says to choose Add to Home Screen. Hidden once installed, inside the app, or for 7 days after "Not now".
 */
export function InstallPrompt() {
  const [mode, setMode] = useState<'none' | 'button' | 'ios' | 'ios-other' | 'done'>('none');
  const [evt, setEvt] = useState<BIP | null>(null);
  const [guide, setGuide] = useState(false);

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
    <>
      <div className="install card">
        <div className="install-body">
          <strong>Get the Cesspro WiFi app</strong>
          <div className="muted">Buy plans in two taps, keep your codes, and get a reminder before your plan runs out. Free, no app store needed.</div>
          {mode === 'ios-other' && <p className="muted" style={{ margin: '8px 0 0' }}>Open this page in <strong>Safari</strong>, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>}
          <div className="install-actions">
            {mode === 'button' && <button onClick={install}>Install app</button>}
            {mode === 'ios' && <button onClick={() => setGuide(true)}>Install app</button>}
            <button className="alt sm" onClick={hide}>Not now</button>
          </div>
        </div>
      </div>
      {guide && (
        // Apple lets no website open Safari's Add to Home Screen itself (the Web Share sheet does not include it),
        // so this points at Safari's own Share button and says what to tap next.
        <div className="ios-guide" role="dialog" aria-label="Add Cesspro WiFi to your home screen" onClick={() => setGuide(false)}>
          <div className="ios-guide-card" onClick={(e) => e.stopPropagation()}>
            <strong>Two taps to install</strong>
            <ol className="install-steps">
              <li>Tap <strong>Share</strong> <svg aria-hidden width="16" height="18" viewBox="0 0 16 20" style={{ verticalAlign: -3 }}><path d="M8 1v12M4 5l4-4 4 4" fill="none" stroke="#0071e3" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /><path d="M5 8H2v11h12V8h-3" fill="none" stroke="#0071e3" strokeWidth="1.8" strokeLinejoin="round" /></svg> in Safari&apos;s bar below. <span className="muted">(Newer iPhones: tap <strong>•••</strong> first, then Share.)</span></li>
              <li>Scroll down and choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
            </ol>
            <button className="alt sm" onClick={() => setGuide(false)}>Close</button>
          </div>
          <div className="ios-guide-arrow" aria-hidden>↓</div>
        </div>
      )}
    </>
  );
}
