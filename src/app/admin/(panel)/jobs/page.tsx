import Link from 'next/link';
import { q } from '@/lib/db';
import { currentAdmin, requireAdmin } from '@/lib/auth';
import { naira, when } from '@/lib/format';
import { JOB_STATUSES, JOB_TAG, SERVICE_OPTIONS, label } from '@/lib/services';
import { deleteJob, saveJob } from '../../services-actions';

type Job = {
  id: string; created_at: Date; updated_at: Date; lead_id: string | null; title: string; service: string | null; client_name: string;
  client_phone: string | null; location: string | null; status: string; start_date: string | null; due_date: string | null;
  quote_kobo: string | null; paid_kobo: string; assigned_to: string | null; notes: string | null;
  labour_kobo: string | null; amb_code: string | null; c_amount: string | null; c_status: string | null;
};

const day = (d: string | null) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const amount = (k: string | null) => (k == null ? '' : String(Number(k) / 100));

function JobForm({ j }: { j?: Job }) {
  return (
    <form action={saveJob}>
      {j && <input type="hidden" name="id" value={j.id} />}
      <div className="row">
        <div style={{ flexBasis: 280 }}><label>Job title</label><input name="title" required defaultValue={j?.title} placeholder="CCTV for OKC Lodge" /></div>
        <div><label>Service</label>
          <input name="service" list="svc-options" defaultValue={j?.service ?? ''} />
        </div>
        <div><label>Status</label>
          <select name="status" defaultValue={j?.status ?? 'planned'}>{JOB_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
        </div>
      </div>
      <div className="row">
        <div><label>Client</label><input name="client_name" required defaultValue={j?.client_name} /></div>
        <div><label>Client phone</label><input name="client_phone" inputMode="tel" defaultValue={j?.client_phone ?? ''} /></div>
        <div><label>Location</label><input name="location" defaultValue={j?.location ?? ''} /></div>
      </div>
      <div className="row">
        <div><label>Start date</label><input type="date" name="start_date" defaultValue={j?.start_date ?? ''} /></div>
        <div><label>Finish by</label><input type="date" name="due_date" defaultValue={j?.due_date ?? ''} /></div>
        <div><label>Assigned to</label><input name="assigned_to" defaultValue={j?.assigned_to ?? ''} placeholder="Technician or team" /></div>
      </div>
      <div className="row">
        <div><label>Quoted (₦)</label><input name="quote" inputMode="decimal" defaultValue={amount(j?.quote_kobo ?? null)} /></div>
        <div><label>Paid so far (₦)</label><input name="paid" inputMode="decimal" defaultValue={j ? amount(j.paid_kobo) : ''} /></div>
        <div><label>Labour part of the quote (₦)</label><input name="labour" inputMode="decimal" defaultValue={amount(j?.labour_kobo ?? null)} placeholder="Workmanship, not materials" /></div>
      </div>
      <label>Notes</label>
      <textarea name="notes" className="plain" defaultValue={j?.notes ?? ''} placeholder="Materials, site details, progress…" />
      <p><button>{j ? 'Save job' : 'Add job'}</button></p>
    </form>
  );
}

export default async function Jobs({ searchParams }: { searchParams: Promise<{ status?: string; open?: string; e?: string; saved?: string }> }) {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const sp = await searchParams;
  const owner = (await currentAdmin())?.role === 'owner';
  const status = (JOB_STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status! : '';
  const jobs = await q<Job>(
    `select id, created_at, updated_at, lead_id, title, service, client_name, client_phone, location, status,
            to_char(start_date, 'YYYY-MM-DD') start_date, to_char(due_date, 'YYYY-MM-DD') due_date, quote_kobo, paid_kobo, assigned_to, notes, labour_kobo,
            (select a.code from service_leads l join ambassadors a on a.id = l.ambassador_id where l.id = j.lead_id) amb_code,
            (select c.amount_kobo from commissions c where c.job_id = j.id and c.status <> 'cancelled') c_amount,
            (select c.status from commissions c where c.job_id = j.id and c.status <> 'cancelled') c_status
       from service_jobs j ${status ? 'where status = $1' : `where status in ('planned','scheduled','in_progress')`}
      order by array_position(array['in_progress','scheduled','planned','done','cancelled'], status), start_date nulls last, created_at desc
      limit 300`, status ? [status] : []);
  const counts = Object.fromEntries((await q<{ status: string; n: string }>('select status, count(*) n from service_jobs group by status')).map((r) => [r.status, Number(r.n)]));
  const open = (counts.planned ?? 0) + (counts.scheduled ?? 0) + (counts.in_progress ?? 0);
  const money = await q<{ quoted: string | null; paid: string | null }>(
    `select sum(quote_kobo) quoted, sum(paid_kobo) paid from service_jobs where status <> 'cancelled'`);
  const quoted = Number(money[0]?.quoted ?? 0), paid = Number(money[0]?.paid ?? 0);

  return (
    <>
      <h1>Jobs</h1>
      <p className="muted">Installations and other paid work. Add one here, or turn a lead into a job from <Link href="/admin/leads">Leads</Link>.</p>
      {sp.e && <div className="note bad">{sp.e}</div>}
      {sp.saved && <div className="note ok">Saved.</div>}
      <datalist id="svc-options">{SERVICE_OPTIONS.map((o) => <option key={o} value={o} />)}</datalist>

      <div className="grid">
        <div className="card stat"><div className="muted">Open jobs</div><div className="price">{open}</div></div>
        <div className="card stat"><div className="muted">Quoted (not cancelled)</div><div className="price">{naira(quoted)}</div></div>
        <div className="card stat"><div className="muted">Still to collect</div><div className="price">{naira(Math.max(0, quoted - paid))}</div></div>
      </div>

      <div className="pillbar" style={{ marginTop: 18 }}>
        <Link className={!status ? 'on' : ''} href="/admin/jobs">Open <b>{open}</b></Link>
        {JOB_STATUSES.map((st) => (
          <Link key={st} className={status === st ? 'on' : ''} href={`/admin/jobs?status=${st}`}>{label(st)} <b>{counts[st] ?? 0}</b></Link>
        ))}
      </div>

      {jobs.map((j) => {
        const owed = j.quote_kobo != null ? Number(j.quote_kobo) - Number(j.paid_kobo) : null;
        return (
          <details className="card" key={j.id} id={`job-${j.id}`} open={sp.open === j.id}>
            <summary>
              <strong>{j.title}</strong> <span className={`tag ${JOB_TAG[j.status]}`}>{label(j.status)}</span>
              <span className="muted"> · {j.client_name}{j.location ? ` · ${j.location}` : ''}
                {j.start_date ? ` · starts ${day(j.start_date)}` : ''}{j.assigned_to ? ` · ${j.assigned_to}` : ''}
                {j.quote_kobo != null ? ` · ${naira(Number(j.quote_kobo))}${owed && owed > 0 ? `, ${naira(owed)} to collect` : ', paid'}` : ''}</span>
            </summary>
            <p className="muted" style={{ marginTop: 4 }}>
              {j.client_phone && <><a href={`tel:+${j.client_phone}`}>+{j.client_phone}</a> · <a href={`https://wa.me/${j.client_phone}`} target="_blank" rel="noreferrer">WhatsApp</a> · </>}
              {j.lead_id && <><Link href={`/admin/leads?s=${encodeURIComponent(j.client_phone ?? j.client_name)}`}>From a lead</Link> · </>}
              Updated {when(j.updated_at)}
            </p>
            {j.amb_code && (
              <div className="note">
                Ambassador {j.amb_code} sent this customer.{' '}
                {j.c_amount ? <>Commission {naira(Number(j.c_amount))}, {j.c_status === 'paid' ? 'paid' : j.c_status === 'approved' ? 'approved' : 'waiting'}. <Link href="/admin/ambassadors">Ambassadors</Link></>
                  : /solar/i.test(j.service ?? '') ? 'Their 3% of the whole job is worked out when the job is done and paid in full.'
                  : 'Fill in the labour part of the quote: their 10% of it is worked out when the job is done and paid in full.'}
              </div>
            )}
            <JobForm j={j} />
            {owner && <form action={deleteJob}><input type="hidden" name="id" value={j.id} /><button className="danger sm">Delete job</button></form>}
          </details>
        );
      })}
      {jobs.length === 0 && <div className="note">No jobs here yet.</div>}

      <h2>Add a job</h2>
      <div className="card"><JobForm /></div>
    </>
  );
}
