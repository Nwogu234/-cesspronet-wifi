import 'server-only';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { one, q, tx } from '@/lib/db';
import { JOIN_TEMPLATE, JOIN_TEMPLATE_SHA256 } from '@/lib/join-template';
import { flagJoins } from '@/lib/router-flags';
import { hashToken, newAgentToken } from '@/lib/routers';

// Add a new lodge router with one join file (design: docs/router-join-design.md, Gilfoyle PASS 48e9371).
//   Lord admin: Add router  -> join 'waiting' (code made, hash kept, file downloaded once per visit)
//   router: POST /api/router/join with the code -> 'called' (public facts stored; worker adds the tunnel peer)
//   worker: peer_added, then ready (cert checked over the tunnel, API password held)
//   Lord admin: Confirm (serial and board against the sticker) -> 'confirmed'; only now is a router key made
//   worker: collects the key once, serves the router, pushes the key -> 'joined'
// Cancel or Remove -> 'failed' / 'removed'; an unused code runs out -> 'expired'; the worker takes the peer, door rule,
// hostname and state away -> 'gone'. A 'waiting' join never had a peer, so it goes straight to 'gone'.

export const JOIN_COOKIE = 'cw_router_join';
export const JOIN_FILE_NAME = 'cesspro-join.rsc';
export { JOIN_TEMPLATE_SHA256 };

const SITE = 'https://cesspronet-wifi.vercel.app'; // the same site the agent and the worker talk to
const CODE = /^cpj_[A-Za-z0-9_-]{43}$/;
const ADDRESS = /^10\.77\.0\.(1[5-9]|[2-9][0-9])$/;
const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const WG_KEY = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SHA = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MINUTES = 60; // to use the code; then again to Confirm after the router called in
// The first four lodges were set up by hand at .11-.14; new routers get .15-.99.
const POOL = Array.from({ length: 85 }, (_, i) => `10.77.0.${15 + i}`);

export type JoinStatus = 'waiting' | 'called' | 'confirmed' | 'joined' | 'failed' | 'expired' | 'removed' | 'gone';
export type Join = {
  id: string; lodge_id: string; tunnel_address: string; slug: string; status: JoinStatus; expires_at: Date; made_at: Date;
  called_at: Date | null; serial: string | null; board: string | null; identity: string | null; routeros_version: string | null;
  worker_step: string | null; worker_at: Date | null; confirmed_at: Date | null; joined_at: Date | null; error: string | null;
};

/** The lodge's hostname part, as make-cloudflared-config.py makes it from a router's name. */
export function slugFor(name: string): string | null {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return SLUG.test(s) ? s : null;
}

/** Runs out what is past its time. Cheap, and called wherever joins are read. */
export async function expireJoins() {
  await q(`update router_joins set status = 'gone', error = 'code not used in time' where status = 'waiting' and expires_at < now()`);
  await q(`update router_joins set status = 'expired', error = 'not confirmed in time' where status = 'called' and expires_at < now()`);
  await q(`update router_joins set status = 'failed', error = 'the server did not finish the join'
            where status = 'confirmed' and confirmed_at < now() - interval '30 minutes'`);
}

/** The lodge's current join (anything not 'gone'), or null. */
export async function currentJoin(lodgeId: string): Promise<Join | null> {
  await expireJoins();
  return one<Join>(`select * from router_joins where lodge_id = $1 and status <> 'gone' order by made_at desc limit 1`, [lodgeId]);
}

export type StartResult = { ok: true; code: string } | { ok: false; error: string };

/** A new join for a lodge with no router on the panel yet. Returns the code once; only its hash is kept. */
export async function startJoin(lodgeId: string, adminId: string): Promise<StartResult> {
  if (!UUID.test(lodgeId)) return { ok: false, error: 'No such lodge.' };
  await expireJoins();
  const lodge = await one<{ name: string; has_router: boolean }>(
    `select l.name, exists (select 1 from routers r where r.lodge_id = l.id and (r.agent_token_hash is not null or r.tunnel_address is not null)) has_router
       from lodges l where l.id = $1`, [lodgeId]);
  if (!lodge) return { ok: false, error: 'No such lodge.' };
  if (lodge.has_router) return { ok: false, error: 'This lodge already has a router on the panel.' };
  const slug = slugFor(lodge.name);
  if (!slug) return { ok: false, error: 'This lodge name cannot make a router name. Use letters and digits.' };
  if (await one(`select 1 from router_joins where lodge_id = $1 and status <> 'gone'`, [lodgeId])) {
    return { ok: false, error: 'The last try is still being cleaned up. Wait a minute, then try again.' };
  }
  const code = 'cpj_' + randomBytes(32).toString('base64url');
  try {
    await tx(async (c) => {
      // One join at a time picks an address, so two Lord admins can never get the same one.
      await c.query('lock table router_joins in share row exclusive mode');
      const used = new Set((await c.query<{ a: string }>(
        `select tunnel_address a from router_joins where status <> 'gone'
          union select tunnel_address from routers where tunnel_address is not null`)).rows.map((r) => r.a));
      const address = POOL.find((a) => !used.has(a));
      if (!address) throw new Error('pool');
      await c.query(
        `insert into router_joins (lodge_id, tunnel_address, slug, code_hash, expires_at, made_by)
         values ($1, $2, $3, $4, now() + make_interval(mins => $5), $6)`, [lodgeId, address, slug, hashToken(code), MINUTES, adminId]);
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message === 'pool' ? 'No tunnel addresses left.' : 'Could not start. Try again.' };
  }
  return { ok: true, code };
}

/** The join file for a still-waiting join of this lodge, or null. Values are checked before they go in. */
export async function joinFile(lodgeId: string, code: string): Promise<string | null> {
  if (!CODE.test(code) || !UUID.test(lodgeId)) return null;
  const j = await one<{ tunnel_address: string; code_hash: string }>(
    `select tunnel_address, code_hash from router_joins where lodge_id = $1 and code_hash = $2 and status = 'waiting' and expires_at > now()`,
    [lodgeId, hashToken(code)]);
  if (!j || !same(j.code_hash, hashToken(code))) return null;
  const server = (process.env.JOIN_SERVER_ENDPOINT || '').trim();
  const serverKey = (process.env.JOIN_SERVER_WG_KEY || '').trim();
  if (!IPV4.test(server) || !WG_KEY.test(serverKey) || !ADDRESS.test(j.tunnel_address)) return null;
  return fillTemplate({ site: SITE, code, address: j.tunnel_address, server, serverKey });
}

/** Exactly the five :local lines change; anything else would be a bug, so it throws. */
export function fillTemplate(v: { site: string; code: string; address: string; server: string; serverKey: string }): string {
  if (!/^https:\/\/[a-z0-9.-]+$/.test(v.site) || !CODE.test(v.code) || !ADDRESS.test(v.address) || !IPV4.test(v.server) || !WG_KEY.test(v.serverKey)) {
    throw new Error('join file value not allowed');
  }
  const fill: [string, string][] = [
    [':local site "@SITE@"', `:local site "${v.site}"`],
    [':local code "@CODE@"', `:local code "${v.code}"`],
    [':local me "@ADDRESS@"', `:local me "${v.address}"`],
    [':local server "@SERVER@"', `:local server "${v.server}"`],
    [':local serverKey "@SERVER_KEY@"', `:local serverKey "${v.serverKey}"`],
  ];
  const lines = JOIN_TEMPLATE.split('\n');
  let changed = 0;
  const out = lines.map((l) => {
    const f = fill.find(([from]) => from === l);
    if (!f) return l;
    changed++;
    return f[1];
  });
  if (changed !== fill.length) throw new Error('join template does not have its five lines');
  return out.join('\n');
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const clean = (v: unknown, re: RegExp): string | null => (typeof v === 'string' && re.test(v) ? v : null);

/** The router's one call. Returns 'ok' or a short reason. The answer never carries a secret. */
export async function joinCall(auth: string | null, body: unknown): Promise<{ ok: boolean; status: number; text: string }> {
  const m = /^Bearer (cpj_[A-Za-z0-9_-]{43})$/.exec(auth ?? '');
  if (!m) return { ok: false, status: 401, text: 'bad code' };
  const hash = hashToken(m[1]);
  const b = (body ?? {}) as Record<string, unknown>;
  const wg = clean(b.wg, WG_KEY);
  const cert = typeof b.cert === 'string' ? b.cert.replace(/:/g, '').toLowerCase() : '';
  const serial = typeof b.serial === 'string' && /^[A-Za-z0-9-]{0,32}$/.test(b.serial) ? b.serial : null;
  const board = clean(b.board, /^[\x20-\x7e]{1,64}$/);
  const identity = clean(b.identity, /^[\x20-\x7e]{0,64}$/);
  const version = clean(b.version, /^[\x20-\x7e]{1,40}$/);
  if (!wg || !SHA.test(cert) || serial === null || !board) return { ok: false, status: 400, text: 'bad facts' };
  await expireJoins();
  const updated = await tx(async (c) => {
    const j = (await c.query<{ id: string; code_hash: string; status: string; expires_at: Date }>(
      'select id, code_hash, status, expires_at from router_joins where code_hash = $1 for update', [hash])).rows[0];
    if (!j || !same(j.code_hash, hash)) return 'bad code';
    if (j.status !== 'waiting' || j.expires_at.getTime() < Date.now()) return 'code used or out of time';
    // The same WireGuard key may never be offered twice.
    if ((await c.query(`select 1 from router_joins where wg_public_key = $1 and status <> 'gone'`, [wg])).rowCount) return 'key already used';
    await c.query(
      `update router_joins set status = 'called', called_at = now(), expires_at = now() + make_interval(mins => $2),
              wg_public_key = $3, cert_sha256 = $4, serial = $5, board = $6, identity = $7, routeros_version = $8
        where id = $1`, [j.id, MINUTES, wg, cert, serial, board, identity, version]);
    return 'ok';
  });
  if (updated !== 'ok') return { ok: false, status: updated === 'bad code' ? 401 : 409, text: updated };
  await flagJoins();
  return { ok: true, status: 200, text: 'ok' };
}

/** Lord admin, after checking the serial and board against the sticker. */
export async function confirmJoin(lodgeId: string, adminId: string): Promise<string | null> {
  await expireJoins();
  const done = await tx(async (c) => {
    const j = (await c.query<{ id: string; tunnel_address: string }>(
      `select id, tunnel_address from router_joins where lodge_id = $1 and status = 'called' and worker_step = 'ready' and expires_at > now() for update`,
      [lodgeId])).rows[0];
    if (!j) return false;
    await c.query(`update router_joins set status = 'confirmed', confirmed_by = $2, confirmed_at = now() where id = $1`, [j.id, adminId]);
    await c.query(
      `insert into routers (lodge_id, tunnel_address) values ($1, $2)
       on conflict (lodge_id) do update set tunnel_address = excluded.tunnel_address where routers.agent_token_hash is null`, [lodgeId, j.tunnel_address]);
    return true;
  });
  if (!done) return 'Nothing to confirm yet. Wait until the panel says the router is ready.';
  await flagJoins();
  return null;
}

/** Cancel a join that has not finished, or remove a router that joined this way. The router key stops working at once. */
export async function cancelOrRemove(lodgeId: string): Promise<string | null> {
  const j = await currentJoin(lodgeId);
  if (!j) return 'Nothing to cancel.';
  if (j.status === 'waiting') {
    await q(`update router_joins set status = 'gone', error = 'cancelled' where id = $1 and status = 'waiting'`, [j.id]);
    return null;
  }
  if (!['called', 'confirmed', 'joined'].includes(j.status)) return 'Already being cleaned up.';
  await tx(async (c) => {
    await c.query(`update router_joins set status = $2, error = $3 where id = $1`,
      [j.id, j.status === 'joined' ? 'removed' : 'failed', j.status === 'joined' ? 'removed' : 'cancelled']);
    await c.query(`update routers set agent_token_hash = null, token_created_at = null where lodge_id = $1 and tunnel_address = $2`, [lodgeId, j.tunnel_address]);
  });
  await flagJoins();
  return null;
}

// ---------------------------------------------------------------- worker side

export type WorkerJoin = {
  id: string; status: JoinStatus; name: string; slug: string; address: string; wg_public_key: string | null;
  cert_sha256: string | null; router_token?: string;
};

/**
 * Every join the worker must act on. A confirmed join carries a router key, made here and handed over this once
 * (only its hash is kept); a new one is made if the worker has not finished within 10 minutes.
 */
export async function workerJoins(): Promise<WorkerJoin[]> {
  await expireJoins();
  const rows = await q<Omit<WorkerJoin, 'router_token'> & { lodge_id: string; key_issued_at: Date | null; worker_step: string | null }>(
    `select j.id, j.status::text status, l.name, j.slug, j.tunnel_address address, j.wg_public_key, j.cert_sha256, j.lodge_id, j.key_issued_at, j.worker_step
       from router_joins j join lodges l on l.id = j.lodge_id
      where j.status in ('called', 'confirmed', 'joined', 'failed', 'expired', 'removed') order by j.made_at`);
  const out: WorkerJoin[] = [];
  for (const r of rows) {
    const w: WorkerJoin = { id: r.id, status: r.status, name: r.name, slug: r.slug, address: r.address, wg_public_key: r.wg_public_key, cert_sha256: r.cert_sha256 };
    if (r.status === 'confirmed' && (!r.key_issued_at || r.key_issued_at.getTime() < Date.now() - 10 * 60_000)) {
      const { token, hash } = newAgentToken();
      const set = await one(
        `with j as (update router_joins set key_issued_at = now() where id = $1 and status = 'confirmed' returning lodge_id, tunnel_address)
         update routers r set agent_token_hash = $2, token_created_at = now() from j where r.lodge_id = j.lodge_id and r.tunnel_address = j.tunnel_address returning r.id`,
        [r.id, hash]);
      if (set) w.router_token = token;
    }
    out.push(w);
  }
  return out;
}

const STEPS = ['peer_added', 'ready', 'joined', 'gone', 'failed'] as const;

/** The worker reports a step. Only the moves listed here are allowed; anything else is refused. */
export async function workerStep(id: string, step: string, error: unknown): Promise<boolean> {
  if (!UUID.test(id) || !(STEPS as readonly string[]).includes(step)) return false;
  const reason = typeof error === 'string' ? error.replace(/[^\x20-\x7e]/g, '').slice(0, 200) : null;
  const sql: Record<string, string> = {
    peer_added: `update router_joins set worker_step = 'peer_added', worker_at = now() where id = $1 and status = 'called'`,
    ready: `update router_joins set worker_step = 'ready', worker_at = now() where id = $1 and status = 'called'`,
    joined: `update router_joins set status = 'joined', worker_step = 'joined', worker_at = now(), joined_at = now() where id = $1 and status = 'confirmed'`,
    failed: `update router_joins set status = 'failed', worker_step = 'failed', worker_at = now(), error = coalesce($2, 'the server stopped the join')
              where id = $1 and status in ('called', 'confirmed')`,
    gone: `update router_joins set status = 'gone', worker_step = 'gone', worker_at = now() where id = $1 and status in ('failed', 'expired', 'removed')`,
  };
  const r = await q<{ id: string }>(sql[step] + ' returning id', step === 'failed' ? [id, reason] : [id]);
  if (!r.length) return false;
  if (step === 'gone' || step === 'failed') {
    // The router row of an unfinished or removed join gives its address back and keeps no key.
    await q(`update routers r set tunnel_address = null, agent_token_hash = null, token_created_at = null
               from router_joins j where j.id = $1 and r.lodge_id = j.lodge_id and r.tunnel_address = j.tunnel_address
                and j.status in ('gone', 'failed')`, [id]);
  }
  return true;
}
