// auth: agent token (Bearer cag_...), checked by withAgent: kill switch, hash, not revoked or expired, active agent, rate limit.
import { NextResponse, type NextRequest } from 'next/server';
import { withAgent } from '@/lib/agent';
import { q } from '@/lib/db';

/** Staff alerts, newest first, read-only. Security alerts are never shown to an agent. Alert text holds no codes or contact details. */
export async function GET(req: NextRequest) {
  return withAgent(req, async () => {
    const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get('days')) || 7, 1), 30);
    return NextResponse.json({
      alerts: await q(
        `select a.id, a.kind, l.name lodge, a.title, a.body, a.link, a.urgent, a.email_status, a.created_at
           from alerts a left join lodges l on l.id = a.lodge_id
          where a.audience = 'team' and a.created_at > now() - make_interval(days => $1)
          order by a.created_at desc limit 200`, [days]),
    });
  });
}
