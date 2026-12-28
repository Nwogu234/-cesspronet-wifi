'use server';
import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AGENT_TOKEN_COOKIE, newAgentApiToken } from '@/lib/agent';
import { one, q, tx } from '@/lib/db';
import { requireOwner } from '@/lib/auth';
import { str } from '@/lib/format';
import { makeTeamResetLink } from '@/lib/account';
import { alertLordAdmins } from '@/lib/notify';
import { siteUrl } from '@/lib/paystack';
import { logActivity } from '@/lib/activity';

// Team access. Only a Lord admin (role 'owner') can give, change or take away admin access.
// Nobody can change their own access here, and there is always at least one active Lord admin.

const UUID = /^[0-9a-f-]{36}$/;
const ROLES = new Set(['owner', 'admin']);
const back = (m: string, ok = false) => redirect(`/admin/team?${ok ? 'saved' : 'e'}=${encodeURIComponent(m)}`);

/** Gives a customer account admin access. They then log in to /admin with that account's email or phone and password. */
export async function grantAdmin(form: FormData) {
  const me = await requireOwner();
  const customerId = str(form, 'customer_id');
  const role = str(form, 'role');
  if (!UUID.test(customerId) || !ROLES.has(role)) back('Choose an account and a role.');
  const c = await one<{ id: string; full_name: string; email: string | null }>('select id, full_name, email from customers where id = $1', [customerId]);
  if (!c) back('That account was not found.');
  if (!c!.email) back('That account has no email address. Ask them to add one on their My plan page first.');
  const existing = await one<{ id: string; active: boolean }>('select id, active from admins where customer_id = $1', [customerId]);
  if (existing) back(existing.active ? 'That account already has admin access. Change its role below.' : 'That account had admin access before. Switch it back on below.');
  try {
    await q(`insert into admins (full_name, email, password_hash, role, customer_id, granted_by, granted_at)
             values ($1, lower($2), null, $3, $4, $5, now())`, [c!.full_name, c!.email, role, customerId, me.id]);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') back('Another admin login already uses that email address.');
    throw e;
  }
  await logActivity(me.id, 'team', `Gave ${c!.full_name} ${role === 'owner' ? 'Lord admin' : 'admin'} access`);
  back(`${c!.full_name} is now ${role === 'owner' ? 'a Lord admin' : 'an admin'}.`, true);
}

/** Changes someone's role, or switches their access off or back on. Their open admin sessions end. */
export async function changeAdmin(form: FormData) {
  const me = await requireOwner();
  const id = str(form, 'id');
  const role = str(form, 'role');
  const active = str(form, 'active');
  if (!UUID.test(id)) back('Choose a person.');
  if (id === me.id) back('You cannot change your own access. Ask another Lord admin.');
  if (role && !ROLES.has(role)) back('Unknown role.');
  if (active && active !== 'on' && active !== 'off') back('Unknown setting.');
  const result = await tx(async (c) => {
    // Lock all admin rows so two Lord admins cannot remove each other at the same moment.
    await c.query('select id from admins for update');
    const target = (await c.query<{ role: string; active: boolean }>('select role, active from admins where id = $1', [id])).rows[0];
    if (!target || target.role === 'agent') return 'That person was not found.';
    const newRole = role || target.role;
    const newActive = active ? active === 'on' : target.active;
    if (newRole === target.role && newActive === target.active) return 'Nothing changed.';
    const lords = (await c.query<{ n: number }>(
      `select count(*)::int n from admins where active and role = 'owner' and id <> $1`, [id])).rows[0].n;
    if (lords === 0 && !(newActive && newRole === 'owner')) return 'There must always be at least one Lord admin.';
    await c.query('update admins set role = $2, active = $3, changed_at = now() where id = $1', [id, newRole, newActive]);
    return null;
  });
  if (result) back(result);
  const who = await one<{ name: string; role: string; active: boolean }>(
    'select coalesce(c.full_name, a.full_name) name, a.role, a.active from admins a left join customers c on c.id = a.customer_id where a.id = $1', [id]);
  if (who) await logActivity(me.id, 'team', `Changed ${who.name}: ${who.active ? (who.role === 'owner' ? 'Lord admin' : 'Admin') : 'access off'}`);
  back('Saved.', true);
}

/** A 1-hour password reset link for a team member who forgot their password (email reset is off for admin accounts). */
export async function teamResetLink(form: FormData) {
  const me = await requireOwner();
  const id = str(form, 'id');
  if (!UUID.test(id)) back('Choose a person.');
  if (id === me.id) back('You are logged in, so use Change password on your My plan page.');
  const a = await one<{ customer_id: string | null; name: string }>(
    'select a.customer_id, coalesce(c.full_name, a.full_name) name from admins a left join customers c on c.id = a.customer_id where a.id = $1', [id]);
  if (!a?.customer_id) back('This login is not linked to a WiFi account.');
  const token = await makeTeamResetLink(a!.customer_id!, me.id);
  await logActivity(me.id, 'team', `Made a password reset link for ${a!.name}`);
  redirect(`/admin/team?link=${encodeURIComponent(`${siteUrl()}/reset-password?t=${token}`)}&for=${encodeURIComponent(a!.name)}`);
}

/**
 * Clears someone's two-step login (they lost their phone and their recovery codes). Lord admin only, never your own.
 * Their sessions end; a Lord admin then sets it up again at next login. The other Lord admins are told.
 */
export async function resetTwoStep(form: FormData) {
  const me = await requireOwner();
  const id = str(form, 'id');
  if (!UUID.test(id) || id === me.id) back('You cannot reset your own two-step login here.');
  const done = await tx(async (c) => {
    const r = await c.query<{ name: string }>(
      `update admins a set totp_secret_enc = null, totp_enabled_at = null, totp_last_step = null,
              totp_reset_at = now(), totp_reset_by = $2, changed_at = now()
        where a.id = $1 and a.role <> 'agent' and a.totp_enabled_at is not null
        returning coalesce((select c.full_name from customers c where c.id = a.customer_id), a.full_name) name`, [id, me.id]);
    if (!r.rows[0]) return null;
    await c.query('delete from admin_recovery_codes where admin_id = $1', [id]);
    return r.rows[0].name;
  });
  if (!done) back('That person does not have two-step login on.');
  console.warn(`[security] two-step login for admin ${id} reset by ${me.id}`);
  await logActivity(me.id, 'team', `Reset two-step login for ${done}`);
  await alertLordAdmins('Two-step login was reset',
    `${me.full_name} reset two-step login for ${done}. They set it up again at their next login. If this was not expected, check the Team page.`, null);
  back(`Two-step login for ${done} was reset. They set it up again at their next login.`, true);
}

// ---------------------------------------------------------------- agent accounts (Muse)
// An agent account has no password and can't open /admin. It works only through /api/agent/* with a key
// that a Lord admin makes here. The key lasts 30 days at most, and making a new one stops the old one.

/** Makes an agent account. */
export async function createAgent(form: FormData) {
  const me = await requireOwner();
  const name = str(form, 'name').replace(/\s+/g, ' ').trim();
  if (!/^[A-Za-z0-9 ._-]{2,60}$/.test(name)) back('Give the agent a short name (letters and numbers).');
  await q(`insert into admins (full_name, email, password_hash, role, granted_by, granted_at)
           values ($1, $2, null, 'agent', $3, now())`, [name, `agent-${randomBytes(6).toString('hex')}@agents.invalid`, me.id]);
  await logActivity(me.id, 'team', `Made agent account ${name}`);
  back(`Agent account ${name} made. Make it a key below.`, true);
}

/** Makes a new key for an agent account (shown once) and stops any older key. */
export async function issueAgentKey(form: FormData) {
  const me = await requireOwner();
  const id = str(form, 'id');
  // 'leads' = a key that can only add found leads (POST /api/agent/leads). Anything else = a full agent key.
  const scope = str(form, 'scope') === 'leads' ? 'leads' : 'full';
  if (!UUID.test(id)) back('That agent was not found.');
  const { token, hash } = newAgentApiToken();
  const name = await tx(async (c) => {
    const a = (await c.query<{ full_name: string }>(`select full_name from admins where id = $1 and role = 'agent' and active for update`, [id])).rows[0];
    if (!a) return null;
    await c.query(`update agent_tokens set revoked_at = now(), revoked_by = $2 where admin_id = $1 and revoked_at is null`, [id, me.id]);
    await c.query(`insert into agent_tokens (admin_id, token_hash, created_by, expires_at, scope) values ($1, $2, $3, now() + interval '30 days', $4)`, [id, hash, me.id, scope]);
    return a.full_name;
  });
  if (!name) back('That agent was not found, or it is switched off.');
  // Handed to the page in a short-lived cookie, never in the address bar.
  (await cookies()).set(AGENT_TOKEN_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: siteUrl().startsWith('https://'), path: '/admin/team', maxAge: 120 });
  const what = scope === 'leads' ? 'leads-only key' : 'key';
  await logActivity(me.id, 'team', `Made a new ${what} for agent ${name}`);
  await alertLordAdmins(`New agent ${what} made`, `${me.full_name} made a new 30-day ${what} for the agent account ${name}. Any older key for it has stopped working.`, me.id);
  back(`New ${what} for ${name}. Copy it now: it is shown only once.`, true);
}

/** Stops an agent's key at once. With "off", also switches the account off. */
export async function stopAgent(form: FormData) {
  const me = await requireOwner();
  const id = str(form, 'id');
  const off = str(form, 'off') === '1';
  if (!UUID.test(id)) back('That agent was not found.');
  const name = await tx(async (c) => {
    const a = (await c.query<{ full_name: string }>(`select full_name from admins where id = $1 and role = 'agent' for update`, [id])).rows[0];
    if (!a) return null;
    await c.query(`update agent_tokens set revoked_at = now(), revoked_by = $2 where admin_id = $1 and revoked_at is null`, [id, me.id]);
    if (off) await c.query(`update admins set active = false, changed_at = now() where id = $1`, [id]);
    return a.full_name;
  });
  if (!name) back('That agent was not found.');
  await logActivity(me.id, 'team', off ? `Switched off agent ${name}` : `Stopped agent ${name}'s key`);
  await alertLordAdmins(off ? 'Agent account switched off' : 'Agent key stopped', `${me.full_name} ${off ? 'switched off the agent account' : 'stopped the key of'} ${name}.`, me.id);
  back(off ? `${name} is switched off and its key no longer works.` : `${name}'s key no longer works.`, true);
}

/** Switches an agent account back on (it still needs a new key). */
export async function restartAgent(form: FormData) {
  const me = await requireOwner();
  const id = str(form, 'id');
  if (!UUID.test(id)) back('That agent was not found.');
  const r = await one<{ full_name: string }>(`update admins set active = true, changed_at = now() where id = $1 and role = 'agent' returning full_name`, [id]);
  if (r) await logActivity(me.id, 'team', `Switched agent ${r.full_name} back on`);
  back('Agent switched back on. Make it a new key.', true);
}

/**
 * Alert emails on or off for one team member (Admin > Staff alerts). "team" = routers, payments, codes, leads;
 * "security" = codes found on a router with no sale. A Lord admin may set this for anyone, themselves included.
 */
export async function setAlerts(form: FormData) {
  const me = await requireOwner();
  const id = str(form, 'id');
  const kind = str(form, 'kind');
  const on = str(form, 'on');
  if (!UUID.test(id) || !['team', 'security'].includes(kind) || !['on', 'off'].includes(on)) back('Unknown setting.');
  const col = kind === 'security' ? 'gets_security_alerts' : 'gets_alerts';
  const row = await one<{ name: string; email: string | null }>(
    `update admins a set ${col} = $2 where a.id = $1 and a.active and a.role <> 'agent'
     returning coalesce((select full_name from customers where id = a.customer_id), a.full_name) name,
               coalesce((select email from customers where id = a.customer_id), a.email) email`, [id, on === 'on']);
  if (!row) back('That person was not found.');
  if (on === 'on' && kind === 'security') {
    await alertLordAdmins('Security alerts switched on', `${me.full_name} switched on security alert emails for ${row!.name}.`, me.id).catch(() => {});
  }
  back(`${kind === 'security' ? 'Security alerts' : 'Alert emails'} ${on === 'on' ? 'on' : 'off'} for ${row!.name}.`, true);
}

/** Who may mark a found lead "OK to reply" (Leads > Found online). Lord admin sets it for anyone, themselves included. */
export async function setLeadApprover(form: FormData) {
  const me = await requireOwner();
  const id = str(form, 'id');
  const on = str(form, 'on');
  if (!UUID.test(id) || !['on', 'off'].includes(on)) back('Unknown setting.');
  const row = await one<{ name: string }>(
    `update admins a set approves_found_leads = $2 where a.id = $1 and a.active and a.role <> 'agent'
     returning coalesce((select full_name from customers where id = a.customer_id), a.full_name) name`, [id, on === 'on']);
  if (!row) back('That person was not found.');
  await logActivity(me.id, 'team', `${on === 'on' ? 'Let' : 'Stopped'} ${row!.name} ${on === 'on' ? 'OK' : 'OKing'} found leads`);
  back(`${row!.name} ${on === 'on' ? 'can now OK found leads.' : 'can no longer OK found leads.'}`, true);
}
