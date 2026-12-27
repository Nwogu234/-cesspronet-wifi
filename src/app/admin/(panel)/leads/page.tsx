import Link from 'next/link';
import { q } from '@/lib/db';
import { currentAdmin, requireAdmin } from '@/lib/auth';
import { when } from '@/lib/format';
import { LEAD_STATUSES, LEAD_TAG, SERVICE_OPTIONS, label } from '@/lib/services';
import { addLead, deleteLead, leadToJob, setLeadAmbassador, updateLead } from '../../services-actions';
import { unlinkLead } from '../../ambassador-actions';

type Lead = {
  id: string; created_at: Date; source: string; name: string; phone: string; email: string | null; organisation: string | null;
  location: string | null; services: string[]; message: string | null; status: string; notes: string | null; job_id: string | null;
  amb_code: string | null; amb_name: string | null;
};

export default async function Leads({ searchParams }: { searchParams: Promise<{ status?: string; s?: string; e?: string; saved?: string }> }) {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const sp = await searchParams;
  const owner = (await currentAdmin())?.role === 'owner';
  const status = (LEAD_STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status! : '';
  const s = (sp.s ?? '').trim();
  const where: string[] = [];
  const params: unknown[] = [];
  if (status) { params.push(status); where.push(`l.status = $${params.length}`); }
  else if (!s) where.push(`l.status in ('new','contacted','quoted')`);
  if (s) { params.push(`%${s}%`); where.push(`(l.name ilike $${params.length} or l.phone ilike $${params.length} or l.organisation ilike $${params.length} or l.location ilike $${params.length})`); }
  const leads = await q<Lead>(
    `select l.*, (select j.id from service_jobs j where j.lead_id = l.id limit 1) job_id, a.code amb_code, cu.full_name amb_name
       from service_leads l left join ambassadors a on a.id = l.ambassador_id left join customers cu on cu.id = a.customer_id ${where.length ? 'where ' + where.join(' and ') : ''}
      order by (l.status = 'new') desc, l.created_at desc limit 300`, params);
  const counts = Object.fromEntries((await q<{ status: string; n: string }>('select status, count(*) n from service_leads group by status')).map((r) => [r.status, Number(r.n)]));
  const open = (counts.new ?? 0) + (counts.contacted ?? 0) + (counts.quoted ?? 0);

  return (
    <>
      <h1>Leads</h1>
      <p className="muted">Quote requests. Make a job when the client says yes.</p>
      {sp.e && <div className="note bad">{sp.e}</div>}
      {sp.saved && <div className="note ok">Saved.</div>}

      <div className="pillbar">
        <Link className={!status ? 'on' : ''} href="/admin/leads">Open <b>{open}</b></Link>
        {LEAD_STATUSES.map((st) => (
          <Link key={st} className={status === st ? 'on' : ''} href={`/admin/leads?status=${st}`}>{label(st)} <b>{counts[st] ?? 0}</b></Link>
        ))}
      </div>
      <form className="row" method="get" style={{ marginTop: 12 }}>
        {status && <input type="hidden" name="status" value={status} />}
        <div><input name="s" defaultValue={s} placeholder="Search by name, phone, business or place" /></div>
        <div style={{ flex: '0 0 auto' }}><button>Search</button></div>
      </form>

      {leads.map((l) => {
        const wa = l.phone.replace(/\D/g, '');
        return (
          <details className="card" key={l.id} open={l.status === 'new'}>
            <summary>
              <strong>{l.name}</strong>{l.organisation && <span className="muted"> · {l.organisation}</span>}{' '}
              <span className={`tag ${LEAD_TAG[l.status]}`}>{label(l.status)}</span>
              {l.source === 'manual' && <> <span className="tag">Added by hand</span></>}
              {l.source === 'found' && <> <span className="tag ok">Found online</span></>}
              {l.amb_code && <> <span className="tag ok">From ambassador {l.amb_code}</span></>}
              <span className="muted"> · {l.services.join(', ') || 'No service ticked'} · {when(l.created_at)}</span>
            </summary>
            <div className="lead-grid">
              <div>
                <p><a href={`tel:+${wa}`}>+{wa}</a> · <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">WhatsApp</a>{l.email && <> · <a href={`mailto:${l.email}`}>{l.email}</a></>}</p>
                {l.location && <p className="muted">Location: {l.location}</p>}
                {l.message && <p className="lead-msg">{l.message}</p>}
                {l.amb_code && (
                  <p className="muted">Sent by {l.amb_name} ({l.amb_code}). They earn commission when it&apos;s paid.
                    {owner && <> If Cesspro already had this customer, <button form={`unlink-${l.id}`} className="alt sm">remove the ambassador</button></>}</p>
                )}
              </div>
              <form action={updateLead}>
                <input type="hidden" name="id" value={l.id} />
                <input type="hidden" name="filter" value={status} />
                <label>Status</label>
                <select name="status" defaultValue={l.status}>{LEAD_STATUSES.map((st) => <option key={st} value={st}>{label(st)}</option>)}</select>
                <label>Notes</label>
                <textarea name="notes" defaultValue={l.notes ?? ''} placeholder="Called on Monday, site visit Thursday…" className="plain" />
                <p><button>Save</button></p>
              </form>
            </div>
            {!l.amb_code && (
              <form action={setLeadAmbassador} className="row" style={{ marginTop: 4 }}>
                <input type="hidden" name="id" value={l.id} />
                <div><label>Ambassador code from their message</label><input name="ref" required autoCapitalize="characters" maxLength={12} placeholder="e.g. CHIOMA27" /></div>
                <div style={{ flex: '0 0 auto' }}><button className="alt sm">Add code</button></div>
              </form>
            )}
            <div className="row" style={{ alignItems: 'center', marginTop: 4 }}>
              {l.job_id
                ? <p style={{ margin: 0 }}><Link href={`/admin/jobs?open=${l.job_id}#job-${l.job_id}`}>Open the job for this lead ›</Link></p>
                : <form action={leadToJob} style={{ flex: '0 0 auto' }}><input type="hidden" name="id" value={l.id} /><button className="alt sm">Turn into a job</button></form>}
              {owner && l.amb_code && <form id={`unlink-${l.id}`} action={unlinkLead} hidden><input type="hidden" name="id" value={l.id} /></form>}
              {owner && <form action={deleteLead} style={{ flex: '0 0 auto', marginLeft: 'auto' }}><input type="hidden" name="id" value={l.id} /><button className="danger sm">Delete (spam)</button></form>}
            </div>
          </details>
        );
      })}
      {leads.length === 0 && <div className="note">No leads here yet.</div>}

      <h2>Add a lead by hand</h2>
      <form action={addLead} className="card">
        <div className="row">
          <div><label>Name</label><input name="name" required /></div>
          <div><label>Phone</label><input name="phone" required inputMode="tel" /></div>
          <div><label>Email (optional)</label><input name="email" type="email" /></div>
        </div>
        <div className="row">
          <div><label>Business (optional)</label><input name="organisation" placeholder="Hotel, lodge or company" /></div>
          <div><label>Location (optional)</label><input name="location" placeholder="Area, city" /></div>
        </div>
        <label>Services</label>
        <div className="checks">{SERVICE_OPTIONS.map((o) => <label key={o} className="check"><input type="checkbox" name="services" value={o} />{o}</label>)}</div>
        <label>What they need</label>
        <textarea name="message" className="plain" />
        <label>Ambassador code (optional)</label>
        <input name="ref" autoCapitalize="characters" maxLength={12} placeholder="From their WhatsApp message, e.g. CHIOMA27" />
        <p><button>Add lead</button></p>
      </form>
    </>
  );
}
