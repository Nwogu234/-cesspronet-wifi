// auth: agent token (Bearer cag_...), checked by withAgent: kill switch, hash, not revoked or expired, active agent, rate limit.
import { NextResponse, type NextRequest } from 'next/server';
import { withAgent } from '@/lib/agent';
import { q } from '@/lib/db';

/** Real code stock per lodge and plan: counts only, never codes. */
export async function GET(req: NextRequest) {
  return withAgent(req, async () => NextResponse.json({
    stock: await q(
      `select lodge_id, lodge_name lodge, plan_id, plan_name plan, active, low_stock_threshold,
              available::int, held::int, sold::int, dead::int
         from plan_stock order by lodge_name, plan_name`),
  }));
}
