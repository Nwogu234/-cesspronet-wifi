'use client';
import { useEffect, useState } from 'react';

type State = 'loading' | 'unsupported' | 'ios-install' | 'blocked' | 'off' | 'on' | 'working';

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Rejects if the browser has not answered in time, so the button never sits on "Turning on…" for ever. */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** Older Safari only supports the callback form of requestPermission. */
function askPermission(): Promise<NotificationPermission> {
  return new Promise((resolve) => {
    const r = Notification.requestPermission(resolve);
    if (r && typeof r.then === 'function') r.then(resolve, () => resolve(Notification.permission));
  });
}

async function save(sub: PushSubscription, wantsPromos: boolean, lodge?: string) {
  const res = await fetch('/api/push/subscribe', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON(), wantsPromos, lodge }),
  });
  if (!res.ok) throw new Error('save failed');
}

/**
 * "Get alerts on this phone": plan ending reminders, maintenance notices and (if ticked) offers.
 * Once alerts are on for this phone the box disappears (CLEMENCE, 27 Dec); turning them off, or offers, is only on
 * Profile, which passes `manage`.
 */
export function PushOptIn({ publicKey, lodge, compact, manage, remind }: { publicKey: string; lodge?: string; compact?: boolean; manage?: boolean;
  /** A one-tap button under the plan card instead of the box (CLEMENCE, 29 Dec): "data" for plans with a data limit. */
  remind?: 'data' | 'time' }) {
  const [state, setState] = useState<State>('loading');
  const [justOn, setJustOn] = useState(false);
  const [promos, setPromos] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setState(ios && !standalone ? 'ios-install' : 'unsupported');
        return;
      }
      if (Notification.permission === 'denied') { setState('blocked'); return; }
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        const sub = await reg.pushManager.getSubscription();
        setPromos(localStorage.getItem('cw_promos') !== 'no');
        if (sub) await save(sub, localStorage.getItem('cw_promos') !== 'no', lodge).catch(() => {});
        setState(sub ? 'on' : 'off');
      } catch { setState('unsupported'); }
    })();
  }, [lodge]);

  async function turnOn() {
    setError(''); setState('working');
    try {
      // The permission box waits for the guest, so it gets longer; the rest is the browser and our server.
      const permission = await within(askPermission(), 120_000);
      if (permission !== 'granted') {
        if (permission === 'denied') setState('blocked');
        else { setError('Alerts were not allowed. Tap Turn on alerts again and choose Allow.'); setState('off'); }
        return;
      }
      const reg = await within(navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready), 15_000);
      const sub = (await reg.pushManager.getSubscription()) ?? await within(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }), 20_000);
      await within(save(sub, promos, lodge), 15_000);
      setJustOn(true);
      setState('on');
    } catch {
      setError('Could not turn on alerts. Check you are online, then try again.');
      setState('off');
    }
  }

  async function turnOff() {
    setState('working');
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) {
      await fetch('/api/push/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
    setState('off');
  }

  async function togglePromos(v: boolean) {
    setPromos(v); localStorage.setItem('cw_promos', v ? 'yes' : 'no');
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) await save(sub, v, lodge).catch(() => {});
  }

  if (state === 'loading' || state === 'unsupported') return null;
  if (!manage && state === 'on') {
    // Already on: nothing to show here. Right after turning on, say once where to turn it off.
    return justOn ? <div className="note ok pushbox-done">🔔 Alerts are on. You can turn them off in <a href="/profile">Profile</a>.</div> : null;
  }
  if (remind) {
    // Under the plan card: one button, same job as "Turn on alerts". Offers stay as the guest last chose (on by default).
    if (state === 'ios-install') return <p className="remind-note">To get reminders on iPhone, install the app first (top of this page).</p>;
    if (state === 'blocked') return <p className="remind-note">Reminders are blocked. Allow notifications for this site in your browser settings.</p>;
    return (
      <div className="remind">
        <button className="alt remind-btn" onClick={turnOn} disabled={state === 'working'}>
          <span aria-hidden>🔔</span> {state === 'working' ? 'Turning on…' : remind === 'data' ? 'Let me know when my data is finishing' : 'Let me know when my plan is ending'}
        </button>
        {error && <div className="note bad">{error}</div>}
      </div>
    );
  }
  return (
    <div className={`card pushbox${compact ? ' compact' : ''}`}>
      <div className="pushbox-head">
        <span className="bell" aria-hidden>🔔</span>
        <div>
          <strong>{state === 'on' ? 'Alerts are on for this phone' : 'Get alerts on this phone'}</strong>
          <div className="muted">Know before your plan runs out.</div>
        </div>
      </div>
      {state === 'ios-install' && (
        <div className="note">On iPhone: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>, and turn alerts on there.</div>
      )}
      {state === 'blocked' && <div className="note warn">Alerts are blocked. Allow notifications in your browser settings, then reload.</div>}
      {(state === 'off' || state === 'on' || state === 'working') && (
        <>
          {(manage || state !== 'on') && <label className="check"><input type="checkbox" checked={promos} onChange={(e) => togglePromos(e.target.checked)} />Also send me offers and buy-again reminders</label>}
          <p style={{ margin: '12px 0 0' }}>
            {state === 'on'
              ? <button className="alt sm" onClick={turnOff}>Turn off alerts</button>
              : <button onClick={turnOn} disabled={state === 'working'}>{state === 'working' ? 'Turning on…' : 'Turn on alerts'}</button>}
          </p>
        </>
      )}
      {error && <div className="note bad">{error}</div>}
    </div>
  );
}
