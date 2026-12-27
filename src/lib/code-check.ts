// The router code check: after each full report, compare the codes on the router with the codes the site
// made, loaded and sold. A code that turns up on the router outside a sale is flagged for the Lord admin
// who gets security alerts. What it cannot see: who typed a code on the router (a shared router login
// looks the same for everyone), or a code made and deleted between two full reports.

import { createHash } from 'node:crypto';
import { one } from '@/lib/db';
import { raiseAlert } from '@/lib/alerts';

type Q = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

export type NewFlag = { name: string; kind: 'not_in_site' | 'used_unsold'; profile: string | null; site_plan: boolean; in_use: boolean };

/** Shows only the last two characters of a code, for lists and emails. */
export function maskCode(name: string): string {
  const tail = name.slice(-2);
  return '•'.repeat(Math.max(2, Math.min(8, name.length - 2))) + tail;
}

/**
 * Runs inside the report's transaction, after router_users has been replaced. Returns the flags that are new
 * with this report (an open or settled flag for the same code and kind is never raised twice).
 */
export async function checkRouterCodes(q: Q, routerId: string): Promise<NewFlag[]> {
  const base = await q(
    `update routers set codes_baselined_at = now() where id = $1 and codes_baselined_at is null returning lodge_id`, [routerId]);
  if (base.length) {
    // First check on this router: everything on it now is "older". Nothing is flagged.
    await q(`insert into router_code_seen (router_id, name, older)
             select router_id, name, true from router_users where router_id = $1 on conflict do nothing`, [routerId]);
    return [];
  }

  // Codes the site itself asked this router to make (they join stock when the router confirms, which can come
  // after the report that first shows them).
  const made = `select 1 from router_commands rc, jsonb_array_elements_text(case when jsonb_typeof(rc.payload->'names') = 'array' then rc.payload->'names' else '[]'::jsonb end) m(name)
                 where rc.router_id = $1 and rc.kind = 'create_users' and rc.status in ('queued', 'sent', 'done')
                   and rc.requested_at > now() - interval '3 days' and m.name = u.name`;

  const fresh = await q(
    `with fresh as (
       insert into router_code_seen (router_id, name)
       select u.router_id, u.name from router_users u where u.router_id = $1
       on conflict do nothing returning name)
     insert into code_flags (router_id, lodge_id, name, kind, profile, site_plan, in_use)
     select $1, r.lodge_id, u.name, 'not_in_site', u.profile,
            exists (select 1 from plans p where p.lodge_id = r.lodge_id and p.router_profile_name = u.profile),
            coalesce(u.uptime_seconds, 0) > 0 or u.bytes_in + u.bytes_out > 0
       from fresh f join router_users u on u.router_id = $1 and u.name = f.name
       join routers r on r.id = $1
      where not exists (select 1 from codes c where c.lodge_id = r.lodge_id and c.code = u.name)
        and not exists (${made})
     on conflict do nothing
     returning name, kind, profile, site_plan, in_use`, [routerId]);

  const unsold = await q(
    `insert into code_flags (router_id, lodge_id, name, kind, profile, site_plan, in_use)
     select $1, r.lodge_id, u.name, 'used_unsold', u.profile, true, true
       from router_users u join routers r on r.id = u.router_id
       join codes c on c.lodge_id = r.lodge_id and c.code = u.name
      where u.router_id = $1 and c.order_id is null
        and (coalesce(u.uptime_seconds, 0) > 0 or u.bytes_in + u.bytes_out > 0)
     on conflict do nothing
     returning name, kind, profile, site_plan, in_use`, [routerId]);

  return [...fresh, ...unsold] as unknown as NewFlag[];
}

/** One short alert text for a batch of new flags. No full codes. */
export function flagSummary(lodge: string, flags: NewFlag[]): { title: string; body: string } {
  const n = flags.length;
  const lines = flags.slice(0, 10).map((f) =>
    `${maskCode(f.name)}  ${f.kind === 'used_unsold' ? 'used, never sold' : f.site_plan ? 'made on router, not in site' : 'new old-style code'}`
    + `${f.profile ? ` (${f.profile})` : ''}${f.in_use ? ', in use' : ''}`);
  if (n > 10) lines.push(`and ${n - 10} more`);
  return { title: `${n} code${n === 1 ? '' : 's'} with no sale at ${lodge}`, body: lines.join('\n') };
}

/**
 * Emails the people with "Security alerts" on (CLEMENCE only, her choice on 27 Dec 2026) about a batch of new
 * flags: one alert per report, codes masked. The same list again within a day sends nothing.
 */
export async function alertCodeFlags(routerId: string, flags: NewFlag[]): Promise<void> {
  const r = await one<{ lodge_id: string; lodge: string }>(
    'select l.id lodge_id, l.name lodge from routers r join lodges l on l.id = r.lodge_id where r.id = $1', [routerId]);
  if (!r) return;
  const { title, body } = flagSummary(r.lodge, flags);
  const list = createHash('sha256').update(flags.map((f) => `${f.kind}:${f.name}`).sort().join(',')).digest('hex').slice(0, 16);
  await raiseAlert({
    kind: 'unpaid_code', audience: 'security', lodgeId: r.lodge_id, title, body, link: '/admin/activity',
    // a code made on the router for a site plan, or a site code used unsold, is money not coming in: send at night too
    urgent: flags.some((f) => f.kind === 'used_unsold' || f.site_plan),
    dedupeKey: `unpaid:${r.lodge_id}:${new Date().toISOString().slice(0, 10)}:${list}`,
  });
}
