'use client';
import { useEffect, useState } from 'react';

const INSTALLED_KEY = 'cw_app_installed';
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** Registers the service worker on every page, so the site can be installed as an app. Opening the app marks this phone as installed. */
export function RegisterSW() {
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    if (isStandalone()) localStorage.setItem(INSTALLED_KEY, '1');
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
  const [manual, setManual] = useState(false);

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
    // The browser allows one prompt per page load. If it is gone or refuses, say how to install from the browser menu instead of doing nothing.
    if (!evt) { setManual(true); return; }
    try {
      await evt.prompt();
      const { outcome } = await evt.userChoice;
      setEvt(null);
      setMode(outcome === 'accepted' ? 'done' : 'none');
    } catch {
      setEvt(null);
      setManual(true);
    }
  };

  if (mode === 'none') return null;
  if (mode === 'done') return <div className="install-float done" role="status"><div className="install-text"><strong>Installed.</strong><span>Open Cesspro WiFi from your home screen.</span></div><button className="install-close" aria-label="Close" onClick={() => setMode('none')}>×</button></div>;
  return (
    <>
      <div className="install-float" role="region" aria-label="Install the app">
        <div className="install-text">
          <strong>Get the Cesspro WiFi app</strong>
          <span>{manual ? 'Open your browser menu (⋮) and choose Install app or Add to Home screen.' : mode === 'ios-other' ? 'Open this page in Safari to install it.' : 'Buy plans faster and get plan reminders.'}</span>
        </div>
        {mode === 'button' && <button className="sm" onClick={install}>Install</button>}
        {mode === 'ios' && <button className="sm" onClick={() => setGuide(true)}>Install</button>}
        <button className="install-close" aria-label="Not now" onClick={hide}>×</button>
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

/**
 * "Install the Cesspro app" bar at the top of My WiFi (CLEMENCE, 29 Dec): shown on every visit until the app is
 * installed. × hides it for this visit only. Never shown inside the app, or once this phone has opened the app.
 * Android/desktop Chrome: a real Install button (or menu steps when the browser gives none). iPhone: the Share steps.
 */
export function InstallBar() {
  const [mode, setMode] = useState<'none' | 'android' | 'ios' | 'ios-other'>('none');
  const [evt, setEvt] = useState<BIP | null>(null);
  const [steps, setSteps] = useState(false);
  const [guide, setGuide] = useState(false);

  useEffect(() => {
    if (isStandalone() || localStorage.getItem(INSTALLED_KEY) || sessionStorage.getItem('cw_install_bar_closed')) return;
    const ua = navigator.userAgent;
    const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    if (ios) { setMode(/crios|fxios|edgios|opios/i.test(ua) ? 'ios-other' : 'ios'); return; }
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as BIP); setMode('android'); };
    const onInstalled = () => { localStorage.setItem(INSTALLED_KEY, '1'); setMode('none'); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    // Phones only, when the browser gives no Install prompt: still show it, with the menu steps.
    const mobile = /android|mobile/i.test(ua);
    const t = mobile ? setTimeout(() => setMode((m) => (m === 'none' ? 'android' : m)), 1500) : undefined;
    // Chrome on Android can tell us the app is already installed.
    const related = (navigator as { getInstalledRelatedApps?: () => Promise<unknown[]> }).getInstalledRelatedApps;
    related?.call(navigator).then((apps) => { if (apps.length) { localStorage.setItem(INSTALLED_KEY, '1'); clearTimeout(t); setMode('none'); } }).catch(() => {});
    return () => { clearTimeout(t); window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  if (mode === 'none') return null;
  const close = () => { sessionStorage.setItem('cw_install_bar_closed', '1'); setMode('none'); };
  const install = async () => {
    if (mode === 'ios') { setGuide(true); return; }
    if (!evt) { setSteps(true); return; }
    try {
      await evt.prompt();
      const { outcome } = await evt.userChoice;
      setEvt(null);
      if (outcome === 'accepted') { localStorage.setItem(INSTALLED_KEY, '1'); setMode('none'); }
    } catch { setEvt(null); setSteps(true); }
  };
  return (
    <>
      <div className="install-bar" role="region" aria-label="Install the Cesspro app">
        <img src="/icon-192.png" alt="" className="install-bar-icon" />
        <div className="install-text">
          <strong>Install the Cesspro app</strong>
          <span>{steps ? 'Tap your browser menu (⋮), then Install app or Add to Home screen.' : mode === 'ios-other' ? 'Open this page in Safari to install it.' : 'Your code and plan, one tap away.'}</span>
        </div>
        {mode !== 'ios-other' && !steps && <button className="sm" onClick={install}>Install</button>}
        <button className="install-close" aria-label="Close" onClick={close}>×</button>
      </div>
      {guide && (
        <div className="ios-guide" role="dialog" aria-label="Add Cesspro WiFi to your home screen" onClick={() => setGuide(false)}>
          <div className="ios-guide-card" onClick={(e) => e.stopPropagation()}>
            <strong>Two taps to install</strong>
            <ol className="install-steps">
              <li>Tap <strong>Share</strong> in Safari&apos;s bar below. <span className="muted">(Newer iPhones: tap <strong>•••</strong> first.)</span></li>
              <li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
            </ol>
            <button className="alt sm" onClick={() => setGuide(false)}>Close</button>
          </div>
          <div className="ios-guide-arrow" aria-hidden>↓</div>
        </div>
      )}
    </>
  );
}
