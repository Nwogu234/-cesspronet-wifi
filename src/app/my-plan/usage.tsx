import { ago, when } from '@/lib/format';
import type { OrderView } from '@/lib/orders';

/** "2 days 4 h", "5 h 20 min", "12 min". */
export function span(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} day${d > 1 ? 's' : ''}${h ? ` ${h} h` : ''}`;
  if (h > 0) return `${h} h${m ? ` ${m} min` : ''}`;
  return `${m} min`;
}
export function size(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

export type Usage =
  | { kind: 'unknown'; why: string }
  | { kind: 'waiting'; checked: Date }
  | { kind: 'active' | 'finished'; checked: Date; started: Date; ends: Date | null; usedS: number; leftS: number | null; totalS: number | null;
      dataUsed: number | null; dataTotal: number | null };

/**
 * Plan usage for one code, from what the lodge's router last reported (copied onto the code by saveReport).
 * Only figures the router really gave are shown; nothing is estimated.
 */
export function usageOf(o: OrderView): Usage {
  if (!o.code || o.status !== 'fulfilled') return { kind: 'unknown', why: '' };
  if (!o.last_synced_at) {
    return { kind: 'unknown', why: o.router_seen_at ? `The ${o.lodge_name} router has not shown this code yet. Usage appears here after you first log in.` : `Usage for ${o.lodge_name} is not available yet.` };
  }
  const checked = new Date(o.last_synced_at);
  if (!o.first_used_at) return { kind: 'waiting', checked };
  const started = new Date(o.first_used_at);
  const ends = o.ends_at ? new Date(o.ends_at) : null;
  const now = Date.now();
  const finished = ends !== null && ends.getTime() <= now;
  const until = finished ? ends!.getTime() : now;
  const usedS = Math.max(0, (until - started.getTime()) / 1000);
  const leftS = ends ? Math.max(0, (ends.getTime() - now) / 1000) : null;
  const dataUsed = o.data_used_bytes !== null ? Number(o.data_used_bytes) : null;
  const dataTotal = o.data_left_bytes !== null && dataUsed !== null ? dataUsed + Number(o.data_left_bytes) : null;
  return { kind: finished ? 'finished' : 'active', checked, started, ends, usedS, leftS, totalS: ends ? (ends.getTime() - started.getTime()) / 1000 : null, dataUsed, dataTotal };
}

/** One line for a list row: "Active · 2 days left", "Finished · 3.20 GB used". */
export function usageShort(u: Usage): string | null {
  if (u.kind === 'waiting') return 'Not started';
  if (u.kind === 'active') return `Active${u.leftS !== null ? ` · ${span(u.leftS)} left` : ''}`;
  if (u.kind === 'finished') return `Finished${u.dataUsed !== null ? ` · ${size(u.dataUsed)} used` : ''}`;
  return null;
}

/** The usage panel: time used and left, data used, with bars, and when the router last reported. */
export function UsagePanel({ u, dark }: { u: Usage; dark?: boolean }) {
  if (u.kind === 'unknown') return u.why ? <p className={`usage-none${dark ? ' dark' : ''}`}>{u.why}</p> : null;
  if (u.kind === 'waiting') {
    return <div className={`usage${dark ? ' dark' : ''}`}><p className="usage-state">Not started yet. Your plan time starts when you first log in with this code.</p><p className="usage-checked">Checked {ago(u.checked)}</p></div>;
  }
  const timePct = u.totalS ? Math.min(100, (u.usedS / u.totalS) * 100) : null;
  const dataPct = u.dataTotal ? Math.min(100, ((u.dataUsed ?? 0) / u.dataTotal) * 100) : null;
  return (
    <div className={`usage${dark ? ' dark' : ''}`}>
      <p className="usage-state">{u.kind === 'finished' ? <>Plan finished {when(u.ends)}</> : <>Plan started {when(u.started)}</>}</p>
      <div className="usage-row">
        <div className="usage-head"><span>Time</span><span><b>{span(u.usedS)}</b> used{u.leftS !== null && u.kind === 'active' && <> · <b>{span(u.leftS)}</b> left</>}</span></div>
        {timePct !== null && <div className="usage-bar"><i style={{ width: `${timePct}%` }} /></div>}
      </div>
      {u.dataUsed !== null && (
        <div className="usage-row">
          <div className="usage-head"><span>Data</span><span><b>{size(u.dataUsed)}</b> used{u.dataTotal ? <> of {size(u.dataTotal)}</> : ' (no data limit)'}</span></div>
          {dataPct !== null && <div className="usage-bar"><i style={{ width: `${dataPct}%` }} /></div>}
        </div>
      )}
      <p className="usage-checked">From the lodge router, checked {ago(u.checked)}</p>
    </div>
  );
}
