import 'server-only';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { one, q, tx } from '@/lib/db';
import { alertCodeFlags, checkRouterCodes, type NewFlag } from '@/lib/code-check';

// ---------------------------------------------------------------- tokens

/** Carries a just-made agent token to the router page once. */
export const TOKEN_COOKIE = 'cw_router_token';

export function newAgentToken(): { token: string; hash: string } {
  const token = 'cra_' + randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** The router whose agent token is in the Authorization header, or null. */
export async function routerFromRequest(auth: string | null): Promise<{ id: string; lodge_id: string; hash: string } | null> {
  const hash = tokenHashFromHeader(auth);
  if (!hash) return null;
  const r = await one<{ id: string; lodge_id: string; agent_token_hash: string }>(
    'select id, lodge_id, agent_token_hash from routers where agent_token_hash = $1', [hash]);
  if (!r) return null;
  const a = Buffer.from(r.agent_token_hash), b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b) ? { id: r.id, lodge_id: r.lodge_id, hash } : null;
}

/** sha256 of a well-formed agent token in an Authorization header, without touching the database. */
export function tokenHashFromHeader(auth: string | null): string | null {
  const m = /^Bearer (cra_[A-Za-z0-9_-]{20,100})$/.exec(auth ?? '');
  return m ? hashToken(m[1]) : null;
}

// ---------------------------------------------------------------- parsing what routers send

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Lodge routers run on Lagos time (UTC+1, no daylight saving). */
const ROUTER_OFFSET = '+01:00';

/**
 * A time as a router writes it: ISO 8601, unix seconds, "2026-12-24 10:00:00", or RouterOS's
 * "dec/24/2026 10:00:00". Times without a zone are taken as Lagos time. Returns null if unreadable.
 */
export function parseRouterTime(raw: unknown): Date | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 1e9 ? new Date(raw * 1000) : null;
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (/^\d{10}$/.test(s)) return new Date(Number(s) * 1000);
  // yyyymmddhhmm, as the v3 expiry script stamps ACT: and EXP:
  let m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(s);
  if (m) return valid(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00${ROUTER_OFFSET}`);
  m =/^([a-z]{3})\/(\d{2})\/(\d{4})[ T](\d{2}:\d{2}(?::\d{2})?)$/i.exec(s);
  if (m) {
    const mon = MONTHS.indexOf(m[1].toLowerCase());
    if (mon < 0) return null;
    return valid(`${m[3]}-${String(mon + 1).padStart(2, '0')}-${m[2]}T${m[4]}${ROUTER_OFFSET}`);
  }
  m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  if (m) return valid(`${m[1]}T${m[2]}${m[3] ?? ROUTER_OFFSET}`);
  return null;
}

function valid(iso: string): Date | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The ACT:/EXP: stamps Muse's expiry script writes into a hotspot user's comment. */
export function parseStamps(comment: string | null | undefined): { activated_at: Date | null; expires_at: Date | null } {
  const field = (key: string) => {
    const m = new RegExp(`(?:^|;)\\s*${key}:([^;]+)`, 'i').exec(comment ?? '');
    return m ? parseRouterTime(m[1]) : null;
  };
  return { activated_at: field('ACT'), expires_at: field('EXP') };
}

const int = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : null;
};
const text = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// ---------------------------------------------------------------- reports

export type Report = {
  identity?: string; version?: string; board?: string; uptime?: number; cpu?: number; clock?: string | number;
  sessions?: { user?: string; mac?: string; address?: string; uptime?: number; bytes_in?: number; bytes_out?: number }[];
  users?: { name?: string; id?: string; profile?: string; comment?: string; disabled?: boolean | string; bytes_in?: number; bytes_out?: number; limit_bytes_total?: number; uptime?: number }[];
  traffic?: { rx?: number; tx?: number };
  /** The tunnel worker reads the user list first and the open sessions after it (from 29 Dec), and says so. */
  read_order?: string;
};

// ---------------------------------------------------------------- tunnel worker

/** True when the header carries the tunnel worker's token. Only its sha256 is configured (ROUTER_WORKER_TOKEN_SHA256). */
export function isWorker(auth: string | null): boolean {
  const want = (process.env.ROUTER_WORKER_TOKEN_SHA256 || '').trim().toLowerCase();
  const m = auth?.match(/^Bearer (crw_[A-Za-z0-9_-]{20,100})$/);
  if (!/^[0-9a-f]{64}$/.test(want) || !m) return false;
  const got = Buffer.from(hashToken(m[1]), 'hex'), exp = Buffer.from(want, 'hex');
  return got.length === exp.length && timingSafeEqual(got, exp);
}

/** Saves one report from a router. `users`, when sent, is the router's whole hotspot user list. */
export async function saveReport(routerId: string, r: Report, from: { worker?: boolean } = {}): Promise<{ sessions: number; users: number | null }> {
  const out = await saveReportTx(routerId, r, from.worker === true && r.read_order === 'users_then_sessions');
  if (out.flags.length) await alertCodeFlags(routerId, out.flags).catch((e) => console.error('code check alert failed', e));
  return { sessions: out.sessions, users: out.users };
}

async function saveReportTx(routerId: string, r: Report, usersFirst: boolean): Promise<{ sessions: number; users: number | null; flags: NewFlag[] }> {
  const clock = parseRouterTime(r.clock);
  const sessions = Array.isArray(r.sessions) ? r.sessions.slice(0, 1000) : [];
  return tx(async (c) => {
  const q = async (text: string, params: unknown[] = []) => (await c.query(text, params as never[])).rows;
  await q(
    `update routers set last_seen_at = now(), identity = coalesce($2, identity), routeros_version = coalesce($3, routeros_version),
            board = coalesce($4, board), uptime_seconds = $5, cpu_load = $6, router_clock = $7,
            clock_skew_seconds = case when $7::timestamptz is null then null else extract(epoch from ($7::timestamptz - now()))::int end,
            active_sessions = $8
      where id = $1`,
    [routerId, text(r.identity), text(r.version, 40), text(r.board, 80), int(r.uptime), int(r.cpu), clock, sessions.length]);

  await q('delete from router_sessions where router_id = $1', [routerId]);
  const s = sessions.map((x) => ({ user_name: text(x.user, 64), mac: text(x.mac, 32), address: text(x.address, 64),
    uptime_seconds: int(x.uptime), bytes_in: int(x.bytes_in), bytes_out: int(x.bytes_out) })).filter((x) => x.user_name);
  if (s.length) {
    await q(`insert into router_sessions (router_id, user_name, mac, address, uptime_seconds, bytes_in, bytes_out)
             select $1, x.user_name, x.mac, x.address, x.uptime_seconds, x.bytes_in, x.bytes_out
               from jsonb_to_recordset($2::jsonb) as x(user_name text, mac text, address text, uptime_seconds bigint, bytes_in bigint, bytes_out bigint)`,
      [routerId, JSON.stringify(s)]);
  }

  let userCount: number | null = null;
  let flags: NewFlag[] = [];
  if (Array.isArray(r.users)) {
    const u = r.users.slice(0, 20000).map((x) => {
      const comment = text(x.comment, 500);
      return { name: text(x.name, 64), ros_id: typeof x.id === 'string' && /^\*[0-9A-F]{1,8}$/.test(x.id) ? x.id : null, profile: text(x.profile, 64), comment,
        disabled: x.disabled === true || x.disabled === 'true' || x.disabled === 'yes',
        bytes_in: int(x.bytes_in) ?? 0, bytes_out: int(x.bytes_out) ?? 0, limit_bytes_total: int(x.limit_bytes_total) || null,
        uptime_seconds: int(x.uptime), ...parseStamps(comment) };
    }).filter((x) => x.name);
    await q('delete from router_users where router_id = $1', [routerId]);
    if (u.length) {
      await q(`insert into router_users (router_id, name, ros_id, profile, comment, disabled, bytes_in, bytes_out, limit_bytes_total, uptime_seconds, activated_at, expires_at)
               select $1, x.name, x.ros_id, x.profile, x.comment, x.disabled, x.bytes_in, x.bytes_out, x.limit_bytes_total, x.uptime_seconds, x.activated_at, x.expires_at
                 from jsonb_to_recordset($2::jsonb) as x(name text, ros_id text, profile text, comment text, disabled boolean, bytes_in bigint, bytes_out bigint,
                      limit_bytes_total bigint, uptime_seconds bigint, activated_at timestamptz, expires_at timestamptz)
               on conflict (router_id, name) do nothing`,
        [routerId, JSON.stringify(u)]);
    }
    userCount = u.length;
    // Copy each sold code's plan usage onto the code itself, so My WiFi can show it and keeps the last known
    // figures once the router finishes or deletes the user. Router times are corrected by the router's clock skew.
    // Counters never go backwards (a counter reset on the router must not make a plan look less used).
    await q(
      `update codes c
          set first_used_at   = coalesce(u.activated_at - make_interval(secs => coalesce(r.clock_skew_seconds, 0)), c.first_used_at),
              ends_at         = coalesce(u.expires_at - make_interval(secs => coalesce(r.clock_skew_seconds, 0)), c.ends_at),
              data_used_bytes = greatest(coalesce(c.data_used_bytes, 0), u.bytes_in + u.bytes_out),
              data_left_bytes = case when u.limit_bytes_total is not null
                                     then greatest(0, u.limit_bytes_total - greatest(coalesce(c.data_used_bytes, 0), u.bytes_in + u.bytes_out)) end,
              time_left_seconds = case when u.expires_at is not null
                                       then greatest(0, extract(epoch from (u.expires_at - make_interval(secs => coalesce(r.clock_skew_seconds, 0)) - now())))::bigint end,
              last_synced_at  = now()
         from router_users u join routers r on r.id = u.router_id
        where u.router_id = $1 and c.lodge_id = r.lodge_id and c.code = u.name and c.order_id is not null`,
      [routerId]);
    // Codes on the router that did not come through a sale.
    // A failed check must never cost the report (the router would look offline), so it runs in a savepoint.
    await q('savepoint code_check');
    try {
      flags = await checkRouterCodes(q, routerId);
      await q('release savepoint code_check');
    } catch (e) {
      await q('rollback to savepoint code_check');
      console.error('code check failed', e);
    }
  }

  // Guests online right now. The expiry script's ACT: stamp can come hours after the first login, so My WiFi
  // showed 0 days for a guest online all along (CLEMENCE, 29 Dec). With no start yet, take the oldest open session's
  // login time; the router's ACT: stamp replaces it when it comes (update above).
  // Open sessions' bytes count toward the stored total (and so the data alerts) ONLY when the tunnel worker read the
  // user list BEFORE the sessions in this same report: then a session that closes in between is in neither list, so
  // the total can come out a little low but never counts a session twice. Any other order (the router's own
  // check-in, an older worker) could count a closing session twice for good, so those reports only set the start.
  await q(
    `update codes c
        set first_used_at   = coalesce(c.first_used_at, now() - make_interval(secs => s.up)),
            data_used_bytes = case when $2 then greatest(coalesce(c.data_used_bytes, 0), coalesce(u.bytes_in + u.bytes_out, 0) + s.bytes) else c.data_used_bytes end,
            data_left_bytes = case when $2 and u.limit_bytes_total is not null
                                   then greatest(0, u.limit_bytes_total - greatest(coalesce(c.data_used_bytes, 0), coalesce(u.bytes_in + u.bytes_out, 0) + s.bytes))
                                   else c.data_left_bytes end,
            last_synced_at  = now()
       from (select user_name, sum(coalesce(bytes_in, 0) + coalesce(bytes_out, 0)) bytes, coalesce(max(uptime_seconds), 0) up
               from router_sessions where router_id = $1 group by user_name) s
       join routers r on r.id = $1
       left join router_users u on u.router_id = $1 and u.name = s.user_name
      where c.lodge_id = r.lodge_id and c.code = s.user_name and c.order_id is not null`,
    [routerId, usersFirst && userCount !== null]);

  const rx = int(r.traffic?.rx), tx = int(r.traffic?.tx);
  if (rx !== null && tx !== null) {
    await q('insert into router_traffic (router_id, rx_bytes, tx_bytes) values ($1, $2, $3) on conflict do nothing', [routerId, rx, tx]);
    await q(`delete from router_traffic where router_id = $1 and at < now() - interval '35 days'`, [routerId]);
  }
  return { sessions: s.length, users: userCount, flags };
  });
}

// ---------------------------------------------------------------- commands

export type Command = { id: string; kind: string; payload: Record<string, unknown> };

/** Hands the router its queued commands, oldest first, and marks them sent. */
export async function claimCommands(routerId: string, viaWorker = false): Promise<Command[]> {
  // service_set is run only by the tunnel worker (it sends its own token as well); a router's own check-in never gets it.
  // A command sent but never answered for 10 minutes is offered again (the router may have restarted),
  // but only kinds that are safe to run twice. A stale top_up or create_users stays 'sent' for an admin to check.
  return q<Command>(
    `update router_commands set status = 'sent', sent_at = now()
      where id in (select id from router_commands
                    where router_id = $1 and ($2::boolean or kind not in ('service_set', 'backup_pull'))
                      and (status = 'queued' or (status = 'sent' and sent_at < now() - interval '10 minutes'
                                                       and kind in ('disable_user', 'enable_user', 'kick')))
                    order by requested_at limit 20 for update skip locked)
      returning id, kind::text, payload`, [routerId, viaWorker]);
}

/** Records how a command went. A finished create_users puts the new codes into the shop's stock. */
export async function finishCommand(routerId: string, id: string, ok: boolean, result: unknown): Promise<boolean> {
  const cmd = await one<{ kind: string; payload: Record<string, unknown>; requested_by: string }>(
    `update router_commands set status = $3, done_at = now(), result = $4::jsonb
      where id = $2 and router_id = $1 and status in ('sent', 'queued')
      returning kind::text, payload, requested_by`,
    [routerId, id, ok ? 'done' : 'failed', JSON.stringify(result ?? null)]);
  if (!cmd) return false;
  if (ok && cmd.kind === 'create_users') {
    const p = cmd.payload as { lodge: string; plan: string; batch: string; names: string[]; is_test?: boolean };
    const rows = p.names.map((code) => ({ lodge: p.lodge, plan: p.plan, batch: p.batch, code, generated_on: new Date().toISOString().slice(0, 10) }));
    await one('select import_codes($1::jsonb, $2, $3, $4)', [JSON.stringify(rows), cmd.requested_by, `router panel ${p.batch}`, p.is_test === true]);
  }
  return true;
}

/** 8-digit codes, kept as text so leading zeros stay. None already used at this lodge or in this set. */
export async function newCodes(lodgeId: string, routerId: string, count: number): Promise<string[]> {
  const out = new Set<string>();
  while (out.size < count) out.add(String(randomInt(0, 100_000_000)).padStart(8, '0'));
  const taken = await q<{ code: string }>(
    `select code from codes where lodge_id = $1 and code = any($3::text[])
      union select name from router_users where router_id = $2 and name = any($3::text[])`, [lodgeId, routerId, [...out]]);
  if (taken.length === 0) return [...out];
  for (const t of taken) out.delete(t.code);
  return [...out, ...(await newCodes(lodgeId, routerId, count - out.size))];
}
