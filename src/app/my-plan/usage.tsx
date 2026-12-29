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

/** The plan's own allowance, from the plan itself: what the guest bought, before the router says anything. */
export type Allowance = { totalS: number | null; dataTotal: number | null };
const allowanceOf = (o: OrderView): Allowance => ({
  totalS: o.duration_minutes ? o.duration_minutes * 60 : null,
  dataTotal: o.data_mb ? o.data_mb * 1024 ** 2 : null,
});

export type Usage =
  | { kind: 'unknown'; why: string; plan: Allowance }
  | { kind: 'waiting'; checked: Date; plan: Allowance }
  | { kind: 'active' | 'finished'; checked: Date; started: Date; ends: Date | null; usedS: number; leftS: number | null; totalS: number | null;
      dataUsed: number | null; dataTotal: number | null; dataLeft: number | null; dataOut: boolean; plan: Allowance };

/**
 * Plan usage for one code, from what the lodge's router last reported (copied onto the code by saveReport).
 * Used figures come only from the router; "left" is the plan's allowance minus what the router counted.
 * A plan is finished when its time is up or (on a data plan) its data is used up.
 */
export function usageOf(o: OrderView): Usage {
  const plan = allowanceOf(o);
  if (!o.code || o.status !== 'fulfilled') return { kind: 'unknown', why: '', plan };
  if (!o.last_synced_at) {
    return { kind: 'unknown', why: o.router_seen_at ? 'Usage shows here after you first connect.' : `Usage for ${o.lodge_name} is not available yet.`, plan };
  }
  const checked = new Date(o.last_synced_at);
  if (!o.first_used_at) return { kind: 'waiting', checked, plan };
  const started = new Date(o.first_used_at);
  const ends = o.ends_at ? new Date(o.ends_at) : null;
  const now = Date.now();
  const dataUsed = o.data_used_bytes !== null ? Number(o.data_used_bytes) : null;
  // The router's own limit wins; else the plan's data size.
  const dataTotal = o.data_left_bytes !== null && dataUsed !== null ? dataUsed + Number(o.data_left_bytes) : plan.dataTotal;
  const dataLeft = dataTotal !== null && dataUsed !== null ? Math.max(0, dataTotal - dataUsed) : null;
  // Finished for data only when the router itself says none is left (it is what cuts the guest off).
  const dataOut = o.data_left_bytes !== null && Number(o.data_left_bytes) === 0;
  const timeUp = ends !== null && ends.getTime() <= now;
  const until = timeUp ? ends!.getTime() : now;
  const usedS = Math.max(0, (until - started.getTime()) / 1000);
  const leftS = ends ? Math.max(0, (ends.getTime() - now) / 1000) : null;
  return { kind: timeUp || dataOut ? 'finished' : 'active', checked, started, ends, usedS, leftS, totalS: ends ? (ends.getTime() - started.getTime()) / 1000 : plan.totalS,
    dataUsed, dataTotal, dataLeft, dataOut, plan };
}

/** One line for a list row: "Active · 2 days left · 1.20 GB left", "Data finished · 4.00 GB used". */
export function usageShort(u: Usage): string | null {
  if (u.kind === 'waiting') return 'Not started';
  if (u.kind === 'active') return ['Active', u.leftS !== null && `${span(u.leftS)} left`, u.dataLeft !== null && `${size(u.dataLeft)} left`].filter(Boolean).join(' · ');
  if (u.kind === 'finished') return `${u.dataOut ? 'Data finished' : 'Finished'}${u.dataUsed !== null ? ` · ${size(u.dataUsed)} used` : ''}`;
  return null;
}

/** "Days" for plans of a day or more, else "Time". */
const timeName = (totalS: number | null) => (totalS !== null && totalS >= 86400 ? 'Days' : 'Time');

function Meter({ name, used, left, total, note }: { name: string; used: string; left: string | null; total: string | null; note?: string }) {
  return (
    <div className="usage-meter">
      <span className="usage-name">{name}</span>
      <span className="usage-nums"><b>{used}</b> used{left !== null && <> · <b>{left}</b> left</>}</span>
      {(total || note) && <span className="usage-of">{total ? `of ${total}` : note}</span>}
    </div>
  );
}
const Bar = ({ pct }: { pct: number | null }) => (pct === null ? null : <div className="usage-bar"><i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>);

/** The usage panel: days (or time) used and left, data used and left, with bars, and when the router last reported. */
export function UsagePanel({ u, dark }: { u: Usage; dark?: boolean }) {
  const cls = `usage${dark ? ' dark' : ''}`;
  if (u.kind === 'unknown') return u.why ? <p className={`usage-none${dark ? ' dark' : ''}`}>{u.why}</p> : null;
  if (u.kind === 'waiting') {
    // Nothing used yet: the whole plan is left.
    return (
      <div className={cls}>
        <p className="usage-state">Not started. It starts when you first connect.</p>
        {u.plan.totalS !== null && <div className="usage-row"><Meter name={timeName(u.plan.totalS)} used={timeName(u.plan.totalS) === 'Days' ? '0 days' : '0 min'} left={span(u.plan.totalS)} total={null} /><Bar pct={0} /></div>}
        <div className="usage-row">
          {u.plan.dataTotal !== null ? <><Meter name="Data" used="0 MB" left={size(u.plan.dataTotal)} total={null} /><Bar pct={0} /></>
            : <Meter name="Data" used="0 MB" left={null} total={null} note="No data limit" />}
        </div>
        <p className="usage-checked">Checked {ago(u.checked)}</p>
      </div>
    );
  }
  const active = u.kind === 'active';
  return (
    <div className={cls}>
      <p className="usage-state">{active ? <>Started {when(u.started)}</> : u.dataOut ? <>Data finished</> : <>Plan finished {when(u.ends)}</>}</p>
      <div className="usage-row">
        <Meter name={timeName(u.totalS)} used={span(u.usedS)} left={u.leftS !== null && active ? span(u.leftS) : null} total={u.totalS ? span(u.totalS) : null} />
        <Bar pct={u.totalS ? (u.usedS / u.totalS) * 100 : null} />
      </div>
      <div className="usage-row">
        {u.dataUsed === null ? <Meter name="Data" used="–" left={null} total={u.dataTotal !== null ? size(u.dataTotal) : null} note="Not reported yet" />
          : u.dataTotal !== null ? <><Meter name="Data" used={size(u.dataUsed)} left={size(u.dataLeft ?? 0)} total={size(u.dataTotal)} /><Bar pct={(u.dataUsed / u.dataTotal) * 100} /></>
          : <Meter name="Data" used={size(u.dataUsed)} left={null} total={null} note="No data limit" />}
      </div>
      <p className="usage-checked">From the lodge router, checked {ago(u.checked)}</p>
    </div>
  );
}
