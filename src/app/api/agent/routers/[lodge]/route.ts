// auth: agent token (Bearer cag_...), checked by withAgent: kill switch, hash, not revoked or expired, active agent, rate limit.
import { NextResponse, type NextRequest } from 'next/server';
import { maskCode, maskIp, maskMac, withAgent } from '@/lib/agent';
import { one, q } from '@/lib/db';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One lodge's router: status, who is connected and its hotspot users. Codes, MACs and IPs are masked. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ lodge: string }> }) {
  return withAgent(req, async () => {
    const { lodge } = await ctx.params;
    if (!UUID.test(lodge)) return NextResponse.json({ error: 'not found' }, { status: 404 });
    const r = await one<{ id: string } & Record<string, unknown>>(
      `select r.id, l.name lodge, r.last_seen_at, coalesce(r.last_seen_at > now() - interval '5 minutes', false) online,
              r.identity, r.routeros_version, r.board, r.uptime_seconds::text, r.cpu_load, r.clock_skew_seconds, r.active_sessions
         from lodges l join routers r on r.lodge_id = l.id where l.id = $1`, [lodge]);
    if (!r) return NextResponse.json({ error: 'not found' }, { status: 404 });
    const [sessions, users] = await Promise.all([
      q<{ user_name: string; mac: string | null; address: string | null; uptime_seconds: string | null; bytes: string }>(
        `select user_name, mac, address, uptime_seconds::text, (coalesce(bytes_in,0) + coalesce(bytes_out,0))::text bytes
           from router_sessions where router_id = $1 order by user_name`, [r.id]),
      q<{ name: string; ros_id: string | null; profile: string | null; disabled: boolean; used: string; limit_bytes_total: string | null;
          activated_at: Date | null; expires_at: Date | null; connected: boolean }>(
        `select u.name, u.ros_id, u.profile, u.disabled, (u.bytes_in + u.bytes_out)::text used, u.limit_bytes_total::text,
                u.activated_at, u.expires_at,
                exists (select 1 from router_sessions s where s.router_id = u.router_id and s.user_name = u.name) connected
           from router_users u where u.router_id = $1 order by u.expires_at nulls last limit 5000`, [r.id]),
    ]);
    const { id: _id, ...router } = r;
    return NextResponse.json({
      router,
      sessions: sessions.map((s) => ({ user: maskCode(s.user_name), mac: maskMac(s.mac), address: maskIp(s.address), uptime_seconds: s.uptime_seconds, bytes: s.bytes })),
      users: users.map(({ name, ...u }) => ({ user: maskCode(name), ...u })),
    });
  });
}
