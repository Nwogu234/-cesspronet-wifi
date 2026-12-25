// auth: agent token (Bearer cag_...), checked by withAgent: kill switch, hash, not revoked or expired, active agent, rate limit.
import { NextResponse, type NextRequest } from 'next/server';
import { withAgent } from '@/lib/agent';
import { q } from '@/lib/db';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The last 50 router commands for a lodge (?lodge=<id>): kind, status and times. Payloads and results are left out (they can hold codes). */
export async function GET(req: NextRequest) {
  return withAgent(req, async () => {
    const lodge = req.nextUrl.searchParams.get('lodge') ?? '';
    if (!UUID.test(lodge)) return NextResponse.json({ error: 'lodge is required' }, { status: 400 });
    return NextResponse.json({
      commands: await q(
        `select c.id, c.kind, c.status, c.requested_at, c.sent_at, c.done_at, c.confirmed_at,
                c.via_token is not null by_agent
           from router_commands c join routers r on r.id = c.router_id
          where r.lodge_id = $1 order by c.requested_at desc limit 50`, [lodge]),
    });
  });
}
