'use server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { one, q } from '@/lib/db';
import { requireOwner } from '@/lib/auth';
import { str } from '@/lib/format';
import { testMode } from '@/lib/mode';
import { flagCommands } from '@/lib/router-flags';
import { cancelOrRemove, confirmJoin, JOIN_COOKIE, startJoin } from '@/lib/router-joins';
import { newAgentToken, newCodes, TOKEN_COOKIE } from '@/lib/routers';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NAME = /^[A-Za-z0-9]{1,64}$/;

type Tab = 'connected' | 'codes' | 'make' | 'history' | 'settings';
/** Back to the router page, on the tab the action came from, with a message. */
const back = (lodgeId: string, msg?: string, ok = false, tab: Tab = 'connected') => {
  const qs = new URLSearchParams();
  if (tab !== 'connected') qs.set('tab', tab);
  if (msg) qs.set(ok ? 'ok' : 'e', msg);
  const query = qs.toString();
  return redirect(`/admin/routers/${lodgeId}${query ? `?${query}` : ''}`);
};

/** The router row for a lodge, made on first use. */
async function routerFor(lodgeId: string): Promise<string> {
  if (!UUID.test(lodgeId)) redirect('/admin/routers');
  const lodge = await one('select 1 from lodges where id = $1', [lodgeId]);
  if (!lodge) redirect('/admin/routers');
  const r = await one<{ id: string }>(
    `insert into routers (lodge_id) values ($1) on conflict (lodge_id) do update set lodge_id = excluded.lodge_id returning id`, [lodgeId]);
  return r!.id;
}

/** New agent token for a lodge's router. The old one stops working at once. Shown to the owner once. */
export async function issueAgentToken(form: FormData) {
  await requireOwner();
  const lodgeId = str(form, 'lodge_id');
  const routerId = await routerFor(lodgeId);
  const { token, hash } = newAgentToken();
  await q('update routers set agent_token_hash = $2, token_created_at = now() where id = $1', [routerId, hash]);
  // Handed to the page in a short-lived cookie, never in the address bar.
  (await cookies()).set(TOKEN_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: `/admin/routers/${lodgeId}`, maxAge: 120 });
  back(lodgeId, 'New router key made. Copy it now: it is shown only once.', true, 'settings');
}

async function queue(lodgeId: string, kind: string, payload: object, adminId: string) {
  const routerId = await routerFor(lodgeId);
  await q('insert into router_commands (router_id, kind, payload, requested_by) values ($1, $2, $3::jsonb, $4)',
    [routerId, kind, JSON.stringify(payload), adminId]);
  const r = await one<{ agent_token_hash: string | null }>('select agent_token_hash from routers where id = $1', [routerId]);
  await flagCommands(r?.agent_token_hash ?? null);
  revalidatePath(`/admin/routers/${lodgeId}`);
}

/** Disable, enable or end the session of one code on the router. */
export async function userAction(form: FormData) {
  const admin = await requireOwner();
  const lodgeId = str(form, 'lodge_id'), name = str(form, 'name'), kind = str(form, 'kind');
  if (!NAME.test(name) || !['disable_user', 'enable_user', 'kick'].includes(kind)) back(lodgeId, 'That action is not allowed.', false, kind === 'kick' ? 'connected' : 'codes');
  await queue(lodgeId, kind, { name }, admin.id);
  back(lodgeId, 'Sent to the router. It runs at the router’s next check-in.', true, kind === 'kick' ? 'connected' : 'codes');
}

/** Adds data and/or time to one code. */
export async function topUp(form: FormData) {
  const admin = await requireOwner();
  const lodgeId = str(form, 'lodge_id'), name = str(form, 'name');
  const addMb = Math.trunc(Number(str(form, 'add_mb') || 0));
  const addMinutes = Math.trunc(Number(str(form, 'add_hours') || 0) * 60);
  if (!NAME.test(name)) back(lodgeId, 'Choose a code.', false, 'codes');
  if (!(addMb >= 0 && addMb <= 100_000 && addMinutes >= 0 && addMinutes <= 60 * 24 * 31) || (addMb === 0 && addMinutes === 0)) {
    back(lodgeId, 'Enter up to 100,000 MB and up to 744 hours, more than zero in total.', false, 'codes');
  }
  await queue(lodgeId, 'top_up', { name, add_mb: addMb, add_minutes: addMinutes }, admin.id);
  back(lodgeId, 'Top-up sent to the router.', true, 'codes');
}

const PROFILE = /^[A-Za-z0-9 _.-]{1,64}$/;

/** Makes new codes on the router for one plan. They join the shop's stock once the router confirms them. */
export async function createCodes(form: FormData) {
  const admin = await requireOwner();
  const lodgeId = str(form, 'lodge_id'), planId = str(form, 'plan_id');
  const count = Math.trunc(Number(str(form, 'count')));
  if (!UUID.test(planId) || !(count >= 1 && count <= 200)) back(lodgeId, 'Choose a plan and a number from 1 to 200.', false, 'make');
  const plan = await one<{ lodge: string; plan: string; profile: string; minutes: number | null }>(
    `select l.name lodge, p.name plan, p.router_profile_name profile, p.duration_minutes minutes
       from plans p join lodges l on l.id = p.lodge_id where p.id = $1 and p.lodge_id = $2`, [planId, lodgeId]);
  if (!plan) back(lodgeId, 'That plan is not at this lodge.', false, 'make');
  // Staff can edit the profile name, and it goes into a router command, so only plain names pass.
  if (!PROFILE.test(plan!.profile ?? '')) back(lodgeId, 'This plan has no valid router profile name. Fix it on the Plans page first.', false, 'make');
  const routerId = await routerFor(lodgeId);
  const names = await newCodes(lodgeId, routerId, count);
  const hours = plan!.minutes ? Math.round(plan!.minutes / 60) : null;
  const batch = `PANEL-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  await queue(lodgeId, 'create_users', {
    lodge: plan!.lodge, plan: plan!.plan, profile: plan!.profile, batch, names, is_test: await testMode(),
    // the comment Muse's expiry script expects on every new code
    comment: `NEWPLAN:${plan!.profile}${hours ? `;HRS:${hours}` : ''}`,
  }, admin.id);
  back(lodgeId, `${count} new codes sent to the router (batch ${batch}). They go on sale once the router confirms them.`, true, 'make');
}

/** Withdraws a command the router has not picked up yet. */
export async function cancelCommand(form: FormData) {
  await requireOwner();
  const lodgeId = str(form, 'lodge_id'), id = str(form, 'id');
  if (UUID.test(id)) await q(`update router_commands set status = 'cancelled', done_at = now() where id = $1 and status in ('queued', 'awaiting_confirm')`, [id]);
  back(lodgeId, 'Cancelled.', true, 'history');
}

/** A Lord admin lets a router change that an agent asked for go ahead. It is recorded who confirmed it. */
export async function confirmCommand(form: FormData) {
  const admin = await requireOwner();
  const lodgeId = str(form, 'lodge_id'), id = str(form, 'id');
  if (!UUID.test(id) || !UUID.test(lodgeId)) back(lodgeId, 'That command was not found.', false, 'history');
  const row = await one<{ hash: string | null }>(
    `update router_commands c set status = 'queued', confirmed_by = $2, confirmed_at = now()
       from routers r where r.id = c.router_id and r.lodge_id = $3 and c.id = $1 and c.status = 'awaiting_confirm'
     returning r.agent_token_hash hash`, [id, admin.id, lodgeId]);
  if (!row) back(lodgeId, 'That command was not waiting for a confirm.', false, 'history');
  await flagCommands(row!.hash);
  revalidatePath(`/admin/routers/${lodgeId}`);
  back(lodgeId, 'Confirmed. It runs at the tunnel worker’s next check.', true, 'history');
}

/** Asks the tunnel worker for a backup of this router now (it also makes one every week by itself). */
export async function backupNow(form: FormData) {
  const admin = await requireOwner();
  const lodgeId = str(form, 'lodge_id');
  if (!UUID.test(lodgeId)) back(lodgeId, 'That lodge was not found.', false, 'history');
  await queue(lodgeId, 'backup_pull', {}, admin.id);
  back(lodgeId, 'Backup asked for. The server makes it at its next check, usually within a minute.', true, 'history');
}

// ---------------------------------------------------------------- add a new router (docs/router-join-design.md)

/** Start a join for a lodge with no router on the panel. The code goes to the page in a short cookie, never the URL. */
export async function addRouter(form: FormData) {
  const admin = await requireOwner();
  const lodgeId = str(form, 'lodge_id');
  const r = await startJoin(lodgeId, admin.id);
  if (!r.ok) back(lodgeId, r.error);
  (await cookies()).set(JOIN_COOKIE, (r as { code: string }).code, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: `/admin/routers/${lodgeId}`, maxAge: 3600 });
  back(lodgeId, 'Join file ready. Download it now.', true);
}

/** After checking the serial number and board against the sticker on the router. */
export async function confirmRouter(form: FormData) {
  const admin = await requireOwner();
  const lodgeId = str(form, 'lodge_id');
  const err = await confirmJoin(lodgeId, admin.id);
  if (err) back(lodgeId, err);
  (await cookies()).delete({ name: JOIN_COOKIE, path: `/admin/routers/${lodgeId}` });
  back(lodgeId, 'Confirmed. The router joins in about a minute.', true);
}

/** Cancel an unfinished join, or remove a router that joined with a join file. */
export async function removeRouter(form: FormData) {
  await requireOwner();
  const lodgeId = str(form, 'lodge_id');
  const err = await cancelOrRemove(lodgeId);
  (await cookies()).delete({ name: JOIN_COOKIE, path: `/admin/routers/${lodgeId}` });
  back(lodgeId, err ?? 'Done. The server takes its part away in about a minute.', !err);
}
