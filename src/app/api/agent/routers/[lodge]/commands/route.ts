// auth: agent token (Bearer cag_...), checked by withAgent: kill switch, hash, not revoked or expired, active agent, rate limit.
import { NextResponse, type NextRequest } from 'next/server';
import { withAgent } from '@/lib/agent';
import { one, q } from '@/lib/db';
import { alertLordAdmins } from '@/lib/notify';
import { flagCommands } from '@/lib/router-flags';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROS_ID = /^\*[0-9A-F]{1,8}$/;
const USER_KINDS = new Set(['disable_user', 'enable_user', 'kick']);
const SERVICES = new Set(['telnet', 'ftp', 'api', 'www', 'www-ssl', 'api-ssl', 'winbox', 'ssh']);
const ACTIONS = new Set(['disable', 'restrict']);
const RANGES = new Set(['mkc', 'tunnel']);
// Changing how staff reach the router waits for a Lord admin's Confirm. Only switching off telnet or ftp does not.
const needsConfirm = (service: string, action: string) => !((service === 'telnet' || service === 'ftp') && action === 'disable');

/**
 * Asks a lodge's router to do something. Allowed: disable_user, enable_user, kick (by the router's own user id,
 * never a code), service_set (fixed services, actions and ranges) and backup_pull. create_users and top_up stay with people.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ lodge: string }> }) {
  return withAgent(req, async (agent) => {
    const { lodge } = await ctx.params;
    if (!UUID.test(lodge)) return NextResponse.json({ error: 'not found' }, { status: 404 });
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return NextResponse.json({ error: 'bad json' }, { status: 400 }); }
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'bad json' }, { status: 400 });
    const kind = String(body.kind ?? '');
    const router = await one<{ id: string; lodge: string; agent_token_hash: string | null }>(
      `select r.id, l.name lodge, r.agent_token_hash from routers r join lodges l on l.id = r.lodge_id where r.lodge_id = $1`, [lodge]);
    if (!router) return NextResponse.json({ error: 'not found' }, { status: 404 });

    let payload: Record<string, string>;
    let status: 'queued' | 'awaiting_confirm' = 'queued';
    if (USER_KINDS.has(kind)) {
      const rosId = String(body.user ?? '');
      if (!ROS_ID.test(rosId)) return NextResponse.json({ error: 'user must be the router user id, such as *1A' }, { status: 400 });
      const u = await one<{ name: string }>('select name from router_users where router_id = $1 and ros_id = $2', [router.id, rosId]);
      if (!u) return NextResponse.json({ error: 'no such user on this router (as of its last report)' }, { status: 404 });
      payload = { name: u.name, ros_id: rosId };
    } else if (kind === 'service_set') {
      const service = String(body.service ?? ''), action = String(body.action ?? ''), range = String(body.range ?? '');
      if (!SERVICES.has(service) || !ACTIONS.has(action)) return NextResponse.json({ error: 'service or action not allowed' }, { status: 400 });
      if (action === 'restrict' && !RANGES.has(range)) return NextResponse.json({ error: 'range must be mkc or tunnel' }, { status: 400 });
      if (service === 'www-ssl' && !(action === 'restrict' && range === 'tunnel')) {
        return NextResponse.json({ error: 'www-ssl carries the panel connection: it can only be limited to the tunnel' }, { status: 400 });
      }
      payload = action === 'restrict' ? { service, action, range } : { service, action };
      if (needsConfirm(service, action)) status = 'awaiting_confirm';
    } else if (kind === 'backup_pull') {
      payload = {};
    } else {
      return NextResponse.json({ error: 'that command is not allowed for agents' }, { status: 403 });
    }

    const row = await one<{ id: string }>(
      `insert into router_commands (router_id, kind, payload, status, requested_by, via_token)
       values ($1, $2, $3::jsonb, $4, $5, $6) returning id`,
      [router.id, kind, JSON.stringify(payload), status, agent.adminId, agent.tokenId]);
    if (status === 'queued') {
      await flagCommands(router.agent_token_hash);
    } else {
      const what = payload.action === 'restrict' ? `limit ${payload.service} to the ${payload.range === 'mkc' ? 'MKController' : 'tunnel'} address` : `switch off ${payload.service}`;
      await alertLordAdmins(`${agent.name} asks to change ${router.lodge}'s router`,
        `${agent.name} asks to ${what} on the ${router.lodge} router. Nothing happens until a Lord admin presses Confirm on that router's page in admin (Router panel).`, null);
    }
    return NextResponse.json({ id: row!.id, status }, { status: 202 });
  });
}

/** Cancels one of this agent's own commands that has not been picked up yet. */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ lodge: string }> }) {
  return withAgent(req, async (agent) => {
    const { lodge } = await ctx.params;
    const id = req.nextUrl.searchParams.get('id') ?? '';
    if (!UUID.test(lodge) || !UUID.test(id)) return NextResponse.json({ error: 'not found' }, { status: 404 });
    const done = await q(
      `update router_commands c set status = 'cancelled', done_at = now()
         from routers r where r.id = c.router_id and r.lodge_id = $1 and c.id = $2 and c.requested_by = $3
          and c.status in ('queued', 'awaiting_confirm') returning c.id`, [lodge, id, agent.adminId]);
    return done.length ? NextResponse.json({ id, status: 'cancelled' }) : NextResponse.json({ error: 'not found or already picked up' }, { status: 404 });
  });
}
