// auth: agent token (Bearer cag_...), checked by withAgent: kill switch, hash, not revoked or expired, active agent,
// rate limit. Both a full key and a leads-only key may use this route; a leads-only key can use nothing else.
import { NextResponse, type NextRequest } from 'next/server';
import { withAgent } from '@/lib/agent';
import { q } from '@/lib/db';
import { checkFoundLead, MAX_PER_CALL } from '@/lib/found-leads';
import { logActivity } from '@/lib/activity';

/**
 * Muse adds leads it found online: `{ "leads": [ { service, who, town, state, need, posted_on, source_url,
 * source_group, draft_reply } ] }`, at most 50 a call. Each arrives as "To check". Add only: nothing is read back,
 * nothing is sent to anyone, and the same post (by link) is never added twice.
 */
export async function POST(req: NextRequest) {
  return withAgent(req, async (caller) => {
    const text = await req.text();
    if (text.length > 200_000) return NextResponse.json({ error: 'too big: send at most 50 leads a call' }, { status: 413 });
    let body: unknown;
    try { body = JSON.parse(text); } catch { return NextResponse.json({ error: 'send JSON' }, { status: 400 }); }
    const list = (body as { leads?: unknown })?.leads;
    if (!Array.isArray(list) || list.length === 0) return NextResponse.json({ error: 'send { "leads": [ ... ] }' }, { status: 400 });
    if (list.length > MAX_PER_CALL) return NextResponse.json({ error: `at most ${MAX_PER_CALL} leads a call` }, { status: 400 });

    let added = 0, duplicates = 0;
    const skipped: { index: number; reason: string }[] = [];
    for (let i = 0; i < list.length; i++) {
      const c = checkFoundLead(list[i]);
      if ('skip' in c) { skipped.push({ index: i, reason: c.skip }); continue; }
      const l = c.lead;
      const r = await q<{ id: string }>(
        `insert into found_leads (added_by, service, who, town, state, need, posted_on, source_url, url_key, source_group, draft_reply)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (url_key) do nothing returning id`,
        [caller.adminId, l.service, l.who, l.town, l.state, l.need, l.posted_on, l.source_url, l.url_key, l.source_group, l.draft_reply]);
      if (r.length) added++; else duplicates++;
    }
    if (added) await logActivity(caller.adminId, 'lead', `${caller.name} added ${added} found lead${added === 1 ? '' : 's'} to check`);
    return NextResponse.json({ added, duplicates, skipped }, { status: added ? 201 : 200 });
  }, { leadsKey: true });
}
