// auth: agent token (Bearer cag_...), checked by withAgent: kill switch, hash, not revoked or expired, active agent, rate limit.
import { NextResponse, type NextRequest } from 'next/server';
import { withAgent } from '@/lib/agent';
import { q } from '@/lib/db';

/** Every lodge and its router's latest state. */
export async function GET(req: NextRequest) {
  return withAgent(req, async () => NextResponse.json({
    routers: await q(
      `select l.id lodge_id, l.name lodge, l.active lodge_active, r.last_seen_at,
              coalesce(r.last_seen_at > now() - interval '5 minutes', false) online, r.identity, r.routeros_version, r.board,
              r.uptime_seconds::text, r.cpu_load, r.clock_skew_seconds, r.active_sessions,
              (select count(*)::int from router_users u where u.router_id = r.id) users,
              (select count(*)::int from router_commands c where c.router_id = r.id and c.status in ('queued', 'sent', 'awaiting_confirm')) open_commands
         from lodges l left join routers r on r.lodge_id = l.id
        order by l.name`),
  }));
}
