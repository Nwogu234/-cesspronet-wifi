import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { one, q } from './db';

// Agent accounts (Muse): a token, never a password or a cookie, and only on /api/agent/*.
// Design: docs/agent-and-2fa-design.md sections 1-4.

export const AGENT_TOKEN_COOKIE = 'cw_agent_token';
const TOKEN_RE = /^Bearer (cag_[A-Za-z0-9_-]{43})$/;
const PER_MINUTE = 60, PER_HOUR = 600;

export const agentApiEnabled = () => process.env.AGENT_API_ENABLED === '1';

export function newAgentApiToken(): { token: string; hash: string } {
  const token = 'cag_' + randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** 'full' = everything agents may do; 'leads' = only adding found leads (POST /api/agent/leads). */
export type AgentScope = 'full' | 'leads';
export type AgentCaller = { tokenId: string; adminId: string; name: string; scope: AgentScope };

function clientIp(req: NextRequest): string | null {
  // Vercel puts the caller's address first in x-forwarded-for.
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || null;
  return ip ? ip.slice(0, 64) : null;
}

/**
 * Runs an agent route. Checks the kill switch, the token (hash, not revoked, not expired, account is an active
 * agent) and the rate limit, then logs the call in agent_calls whatever the outcome (for a well-formed token).
 * A 'leads' key is refused (403) on every route unless the route passes `{ leadsKey: true }`.
 */
export async function withAgent(req: NextRequest, handler: (caller: AgentCaller) => Promise<NextResponse>,
  opts: { leadsKey?: boolean } = {}): Promise<NextResponse> {
  const ip = clientIp(req);
  const path = new URL(req.url).pathname.slice(0, 200);
  if (!agentApiEnabled()) return NextResponse.json({ error: 'agent access is switched off' }, { status: 503 });
  const m = TOKEN_RE.exec(req.headers.get('authorization') ?? '');
  // A malformed header is refused without touching the database or the log.
  if (!m) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const hash = sha256(m[1]);
  const row = await one<{ id: string; admin_id: string; token_hash: string; name: string; scope: AgentScope }>(
    `select t.id, t.admin_id, t.token_hash, a.full_name name, t.scope
       from agent_tokens t join admins a on a.id = t.admin_id
      where t.token_hash = $1 and t.revoked_at is null and t.expires_at > now() and a.role = 'agent' and a.active`, [hash]);
  const good = row && timingSafeEqual(Buffer.from(row.token_hash), Buffer.from(hash));
  const log = (status: number) => q(
    'insert into agent_calls (token_id, admin_id, ip, method, path, status) values ($1, $2, $3, $4, $5, $6)',
    [good ? row!.id : null, good ? row!.admin_id : null, ip, req.method.slice(0, 10), path, status]).catch(() => {});
  if (!good) { await log(401); return NextResponse.json({ error: 'unauthorized' }, { status: 401 }); }
  // Default deny: anything but a full key only works where the route says so.
  if (row!.scope !== 'full' && !(row!.scope === 'leads' && opts.leadsKey)) {
    await log(403);
    return NextResponse.json({ error: 'this key can only add leads' }, { status: 403 });
  }

  const rate = await one<{ per_min: number; per_hour: number }>(
    `select count(*) filter (where at > now() - interval '1 minute')::int per_min, count(*)::int per_hour
       from agent_calls where token_id = $1 and at > now() - interval '1 hour'`, [row!.id]);
  if (!rate || rate.per_min >= PER_MINUTE || rate.per_hour >= PER_HOUR) {
    await log(429);
    return NextResponse.json({ error: 'too many requests' }, { status: 429, headers: { 'retry-after': '60' } });
  }
  await q('update agent_tokens set last_used_at = now(), last_used_ip = $2 where id = $1', [row!.id, ip]);
  let res: NextResponse;
  try {
    res = await handler({ tokenId: row!.id, adminId: row!.admin_id, name: row!.name, scope: row!.scope });
  } catch (e) {
    console.error('[agent] route failed', path, e);
    res = NextResponse.json({ error: 'server error' }, { status: 500 });
  }
  res.headers.set('cache-control', 'no-store');
  await log(res.status);
  return res;
}

// ---------------------------------------------------------------- what an agent may see

/** A WiFi code is never shown to an agent: only its last 4 characters. */
export const maskCode = (s: string | null | undefined) => (s ? `…${s.slice(-4)}` : null);
/** MAC: only the last two parts (enough to tell devices apart on one router). */
export const maskMac = (s: string | null | undefined) => (s ? `…:${s.split(/[:-]/).slice(-2).join(':')}` : null);
/** IP: only the last part. */
export const maskIp = (s: string | null | undefined) => (s ? `….${s.split('.').pop()}` : null);
