import Link from 'next/link';
import { one, q } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { when } from '@/lib/format';
import { CopyCode } from '@/app/copy-code';
import { FOUND_SERVICE_LABEL, FOUND_STATUSES, FOUND_STATUS_LABEL, FOUND_STATUS_TAG, type FoundService, type FoundStatus } from '@/lib/found-leads';
import { closeFoundLead, okFoundLead, repliedFoundLead, saveFoundLead, talkingFoundLead } from '../../found-leads-actions';

type Row = {
  id: string; created_at: Date; service: FoundService; who: string; town: string | null; state: string | null; need: string;
  posted_on: string; source_url: string; source_group: string | null; draft_reply: string; status: FoundStatus;
  ok_name: string | null; ok_at: Date | null; replied_name: string | null; replied_at: Date | null; notes: string | null;
  job_size: string | null; lead_id: string | null; added_name: string | null;
};
const OPEN = ['to_check', 'ok', 'replied'];
const name = (alias: string) => `coalesce((select c.full_name from customers c where c.id = ${alias}.customer_id), ${alias}.full_name)`;

export default async function FoundLeads({ searchParams }: { searchParams: Promise<{ status?: string; e?: string; saved?: string }> }) {
  const admin = await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const sp = await searchParams;
  const status = (FOUND_STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status! : '';
  const canOk = (await one<{ ok: boolean }>('select approves_found_leads ok from admins where id = $1', [admin.id]))?.ok ?? false;
  const rows = await q<Row>(
    `select f.id, f.created_at, f.service, f.who, f.town, f.state, f.need, to_char(f.posted_on, 'YYYY-MM-DD') posted_on, f.source_url,
            f.source_group, f.draft_reply, f.status, ${name('o')} ok_name, f.ok_at, ${name('r')} replied_name, f.replied_at, f.notes,
            f.job_size, f.lead_id, ${name('ad')} added_name
       from found_leads f left join admins o on o.id = f.ok_by left join admins r on r.id = f.replied_by left join admins ad on ad.id = f.added_by
      where f.status = any($1::text[])
      order by array_position(array['to_check','ok','replied','talking','no_answer','not_fit'], f.status),
               (f.service = 'starlink') desc, f.posted_on desc, f.created_at desc limit 300`, [status ? [status] : OPEN]);
  const counts = Object.fromEntries((await q<{ status: string; n: number }>('select status, count(*)::int n from found_leads group by status')).map((r) => [r.status, r.n]));
  const open = OPEN.reduce((n, s) => n + (counts[s] ?? 0), 0);
  const hidden = (id: string) => <><input type="hidden" name="id" value={id} /><input type="hidden" name="filter" value={status} /></>;

  return (
    <>
      <h1>Found online</h1>
      <p className="muted">People who asked online for what Cesspro does. Check each one first. Only after <strong>OK to reply</strong> does someone send the reply, from their own account.</p>
      {sp.e && <div className="note bad">{sp.e}</div>}
      {sp.saved && <div className="note ok">{sp.saved}</div>}
      {!canOk && (counts.to_check ?? 0) > 0 && <div className="note">You can&apos;t OK leads. A Lord admin can let you on the Team page.</div>}

      <div className="pillbar">
        <Link className={!status ? 'on' : ''} href="/admin/found-leads">Open <b>{open}</b></Link>
        {FOUND_STATUSES.map((st) => (
          <Link key={st} className={status === st ? 'on' : ''} href={`/admin/found-leads?status=${st}`}>{FOUND_STATUS_LABEL[st]} <b>{counts[st] ?? 0}</b></Link>
        ))}
      </div>

      {rows.map((l) => {
        const place = [l.town, l.state].filter(Boolean).join(', ');
        const canReply = l.status === 'ok' || l.status === 'replied';
        return (
          <details className="card" key={l.id} open={OPEN.includes(l.status)} style={{ marginTop: 12 }}>
            <summary>
              <strong>{l.who}</strong>{' '}
              <span className={`tag ${l.service === 'starlink' ? 'ok' : ''}`}>{FOUND_SERVICE_LABEL[l.service]}</span>{' '}
              <span className={`tag ${FOUND_STATUS_TAG[l.status]}`}>{FOUND_STATUS_LABEL[l.status]}</span>
              {l.job_size === 'big' && <> <span className="tag warn">Big job</span></>}
              <span className="muted"> · {place || 'Place not given'} · posted {l.posted_on}</span>
            </summary>
            <div className="lead-grid">
              <div>
                <p className="muted" style={{ marginBottom: 4 }}>What they wrote{l.source_group ? ` in ${l.source_group}` : ''}:</p>
                <p className="lead-msg">{l.need}</p>
                <p><a href={l.source_url} target="_blank" rel="noopener noreferrer nofollow">Open the post ↗</a></p>
                <p className="muted" style={{ marginBottom: 4 }}>Draft reply{l.added_name ? ` from ${l.added_name}` : ''}:</p>
                <p className="lead-msg">{l.draft_reply}</p>
                {canReply
                  ? <p><CopyCode code={l.draft_reply} label="Copy reply" ask="Copy the reply:" small /></p>
                  : l.status === 'to_check' && <p className="muted">Copy reply works after it&apos;s OKed.</p>}
                <p className="muted">
                  Found {when(l.created_at)}.
                  {l.ok_at && <> OKed by {l.ok_name ?? 'someone'} {when(l.ok_at)}.</>}
                  {l.replied_at && <> Replied by {l.replied_name ?? 'someone'} {when(l.replied_at)}.</>}
                </p>
              </div>
              <div>
                {l.status === 'to_check' && canOk && (
                  <form action={okFoundLead} style={{ marginBottom: 10 }}>{hidden(l.id)}<button>OK to reply</button></form>
                )}
                {l.status === 'ok' && (
                  <form action={repliedFoundLead} style={{ marginBottom: 10 }}>{hidden(l.id)}<button>I replied</button></form>
                )}
                {l.status === 'replied' && (
                  <form action={talkingFoundLead} style={{ marginBottom: 8 }}>
                    {hidden(l.id)}
                    <label>They answered? Their phone</label>
                    <input name="phone" required inputMode="tel" placeholder="0803 000 0000" />
                    <p><button>Make it a lead</button></p>
                  </form>
                )}
                {l.status === 'talking' && <p><Link href="/admin/leads">Now on the Leads page ›</Link></p>}
                <div className="row" style={{ gap: 8 }}>
                  {l.status === 'replied' && (
                    <form action={closeFoundLead} style={{ flex: '0 0 auto' }}>{hidden(l.id)}<input type="hidden" name="how" value="no_answer" /><button className="alt sm">No answer</button></form>
                  )}
                  {OPEN.includes(l.status) && (
                    <form action={closeFoundLead} style={{ flex: '0 0 auto' }}>{hidden(l.id)}<input type="hidden" name="how" value="not_fit" /><button className="alt sm">Not a fit</button></form>
                  )}
                </div>
                <form action={saveFoundLead} style={{ marginTop: 8 }}>
                  {hidden(l.id)}
                  <label>Job size</label>
                  <select name="job_size" defaultValue={l.job_size ?? ''}>
                    <option value="">Not sure yet</option>
                    <option value="small">Small job</option>
                    <option value="big">Big job (Paschal)</option>
                  </select>
                  <label>Notes</label>
                  <textarea name="notes" defaultValue={l.notes ?? ''} className="plain" />
                  <p><button className="alt sm">Save</button></p>
                </form>
              </div>
            </div>
          </details>
        );
      })}
      {rows.length === 0 && <div className="note" style={{ marginTop: 12 }}>No leads here yet.</div>}
    </>
  );
}
