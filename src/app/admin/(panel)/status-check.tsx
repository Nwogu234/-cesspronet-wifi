'use client';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { askForReports } from '../router-status-actions';

// How long a router may take to answer before it is shown as Offline. The worker checks every 12 s and routers
// every 30 s, so 90 s leaves room for a slow link without keeping Paschal waiting long.
const WINDOW_MS = 90_000;
const FAST_MS = 5_000; // reload while waiting for answers
const MANUAL_MS = 30_000; // after Refresh, enough for every router to answer
const SLOW_MS = 30_000; // reload after that, to keep numbers current
const KEEP_ASKING_MS = 120_000; // a router counts as Online for 5 min after a report, so ask again well before that

type Ctx = { checking: boolean; busy: boolean; recheck: () => void };
const StatusCtx = createContext<Ctx>({ checking: false, busy: false, recheck: () => {} });

/**
 * Wraps router status on a page. On open (and on Refresh) it asks every router for a fresh report and shows
 * "Checking…" instead of "Offline" until the answers arrive, or until 90 seconds pass with no answer.
 * `waiting` is how many connected routers have no recent report, as the server last saw it.
 */
export function StatusCheck({ waiting, children }: { waiting: number; children: ReactNode }) {
  const router = useRouter();
  const [started, setStarted] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [manual, setManual] = useState(false);
  const [stuck, setStuck] = useState(false);
  const lastAsk = useRef(0);

  const ask = useCallback(() => {
    lastAsk.current = Date.now();
    askForReports().then((r) => setStuck(Boolean(r?.serverStuck))).catch(() => {});
  }, []);
  const recheck = useCallback(() => {
    const t = Date.now();
    setStarted(t); setNow(t); setManual(true); ask(); router.refresh();
  }, [ask, router]);

  useEffect(() => { ask(); }, [ask]);

  const elapsed = now - started;
  const checking = waiting > 0 && elapsed < WINDOW_MS;
  // After Refresh, keep reloading for half a minute even if every router looked fine, so the new reports show.
  const busy = checking || (manual && elapsed < MANUAL_MS);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!busy && Date.now() - lastAsk.current >= KEEP_ASKING_MS) ask();
      setNow(Date.now());
      router.refresh();
    }, busy ? FAST_MS : SLOW_MS);
    return () => clearInterval(t);
  }, [busy, ask, router]);

  return (
    <StatusCtx.Provider value={{ checking, busy, recheck }}>
      {stuck && (
        <p className="note bad" role="alert">
          The server link is not answering. Lodges may look Offline and changes wait. Tell CLEMENCE.
        </p>
      )}
      {children}
    </StatusCtx.Provider>
  );
}

/** Status of one router. `fresh` = reported in the last 5 minutes (decided on the server). */
export function RouterStatus({ connected, fresh, as = 'tag' }: { connected: boolean; fresh: boolean; as?: 'tag' | 'dot' | 'text' }) {
  const { checking } = useContext(StatusCtx);
  const state = !connected ? 'none' : fresh ? 'ok' : checking ? 'wait' : 'bad';
  if (as === 'dot') return <span className={`state-dot ${state === 'none' ? '' : state}`} aria-hidden="true" />;
  const label = { none: 'Not connected', ok: 'Online', wait: 'Checking…', bad: 'Offline' }[state];
  if (as === 'text') return <>{label}</>;
  return <span className={`tag ${state === 'none' ? '' : state === 'wait' ? 'wait' : state}`} role="status">{label}</span>;
}

/** Shown in place of the "online now" number while a router has not reported recently. */
export function NotReporting() {
  const { checking } = useContext(StatusCtx);
  return <>{checking ? 'Checking…' : 'Not answering'}</>;
}

/** Asks all routers again, without leaving the page. */
export function RefreshButton() {
  const { busy, recheck } = useContext(StatusCtx);
  return (
    <button type="button" className="sm alt refresh-btn" onClick={recheck} disabled={busy} aria-live="polite">
      {busy ? 'Checking…' : 'Refresh'}
    </button>
  );
}
