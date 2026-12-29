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
  // Online right now but no start saved yet (it is saved with the next report): started when the oldest open session did.
  const openUp = o.open_uptime !== null && o.open_uptime !== undefined ? Number(o.open_uptime) : null;
  if (!o.first_used_at && openUp === null) return { kind: 'waiting', checked, plan };
  const started = o.first_used_at ? new Date(o.first_used_at) : new Date(checked.getTime() - openUp! * 1000);
  // The router's EXP: stamp; until it comes, the plan's length from the start.
  const ends = o.ends_at ? new Date(o.ends_at) : plan.totalS ? new Date(started.getTime() + plan.totalS * 1000) : null;
  const now = Date.now();
  // Whatever the sessions open right now have used (all devices).
  const open = o.open_bytes !== null && o.open_bytes !== undefined ? Number(o.open_bytes) : 0;
  const routerUsed = o.data_used_bytes !== null ? Number(o.data_used_bytes) : null;
  // Stored total (may already include open sessions, from the worker) or the latest user total plus open sessions,
  // whichever is higher; never the stored total plus open sessions, which could add them twice.
  const latest = (o.user_bytes !== null && o.user_bytes !== undefined ? Number(o.user_bytes) : 0) + open;
  const dataUsed = routerUsed !== null || open ? Math.max(routerUsed ?? 0, latest) : null;
  // The router's own limit wins; else the plan's data size.
  const dataTotal = o.data_left_bytes !== null && routerUsed !== null ? routerUsed + Number(o.data_left_bytes) : plan.dataTotal;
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

const DAY = 86400;
const isDays = (totalS: number | null): totalS is number => totalS !== null && totalS >= DAY;
/** "Day 2 of 7": the day the guest is on now, all sessions together. */
const dayOf = (usedS: number, totalS: number) => { const n = Math.max(1, Math.round(totalS / DAY)); return `Day ${Math.min(n, Math.floor(usedS / DAY) + 1)} of ${n}`; };

function Row({ name, main, sub, pct }: { name: string; main: React.ReactNode; sub?: string | null; pct?: number | null }) {
  return (
    <div className="usage-row">
      <div className="usage-meter">
        <span className="usage-name">{name}</span>
        <span className="usage-nums">{main}</span>
        {sub && <span className="usage-of">{sub}</span>}
      </div>
      {pct !== null && pct !== undefined && <div className="usage-bar"><i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>}
    </div>
  );
}

/** The usage panel: one total for the whole plan, all sessions and devices added together. "Day 2 of 7", "1.50 GB used". */
export function UsagePanel({ u, dark }: { u: Usage; dark?: boolean }) {
  const cls = `usage${dark ? ' dark' : ''}`;
  if (u.kind === 'unknown') return u.why ? <p className={`usage-none${dark ? ' dark' : ''}`}>{u.why}</p> : null;
  if (u.kind === 'waiting') {
    const { totalS, dataTotal } = u.plan;
    return (
      <div className={cls}>
        <p className="usage-state">Not started yet. It starts when you first connect.</p>
        {totalS !== null && <Row name={isDays(totalS) ? 'Days' : 'Time'} main={<b>{span(totalS)}</b>} sub="to use" />}
        <Row name="Data" main={<b>{dataTotal !== null ? size(dataTotal) : 'Unlimited'}</b>} />
        <p className="usage-checked">Checked {ago(u.checked)}</p>
      </div>
    );
  }
  const active = u.kind === 'active';
  const dataUsed = u.dataUsed ?? 0;
  return (
    <div className={cls}>
      <p className="usage-state">{active ? <>Started {when(u.started)}</> : u.dataOut ? <>Data finished</> : <>Plan finished {when(u.ends)}</>}</p>
      {isDays(u.totalS)
        ? <Row name="Days" main={<b>{active ? dayOf(u.usedS, u.totalS) : `${Math.round(u.totalS / DAY)} of ${Math.round(u.totalS / DAY)} days`}</b>}
            sub={active && u.leftS !== null ? `${span(u.leftS)} left` : null} pct={(u.usedS / u.totalS) * 100} />
        : <Row name="Time" main={<><b>{span(u.usedS)}</b> used</>} sub={active && u.leftS !== null ? `${span(u.leftS)} left` : null}
            pct={u.totalS ? (u.usedS / u.totalS) * 100 : null} />}
      <Row name="Data" main={<><b>{size(dataUsed)}</b> used</>}
        sub={u.dataTotal !== null ? `of ${size(u.dataTotal)} · ${size(u.dataLeft ?? 0)} left` : 'No data limit'}
        pct={u.dataTotal ? (dataUsed / u.dataTotal) * 100 : null} />
      <p className="usage-checked">From the lodge router, checked {ago(u.checked)}</p>
    </div>
  );
}
