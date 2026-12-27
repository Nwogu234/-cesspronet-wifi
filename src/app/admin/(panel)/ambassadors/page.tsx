import Link from 'next/link';
import { q } from '@/lib/db';
import { isLordAdmin, requireAdmin } from '@/lib/auth';
import { naira, when } from '@/lib/format';
import { LABOUR_RATE_BP, pct, SOLAR_RATE_BP, WAIT_DAYS } from '@/lib/ambassadors';
import { approveCommission, cancelCommission, markCommissionPaid, setAmbassadorStatus } from '../../ambassador-actions';

type Row = {
  id: string; code: string; status: string; created_at: Date; full_name: string; phone: string | null; email: string | null;
  bank_name: string | null; account_number: string | null; account_name: string | null; bank_changed_at: Date | null; clicks: number; leads: number; won: number; owed: string | null; paid: string | null;
};
type Commission = {
  id: string; status: string; rule: string; basis_kobo: string; rate_bp: number; amount_kobo: string; payable_from: Date; note: string | null;
  approved_at: Date | null; paid_at: Date | null; transfer_ref: string | null; job_id: string; job_title: string; code: string; full_name: string;
  bank_name: string | null; account_number: string | null; account_name: string | null; bank_changed_at: Date | null;
};

const DAY = 86400_000;
/** Full account numbers are for Lord admins, who send the transfers. Everyone else sees the last 4 digits. */
const acct = (n: string, lord: boolean) => (lord ? n : `••••••${n.slice(-4)}`);
/** Bank details added or changed in the last 14 days: shown in red beside the payout buttons. */
function BankChanged({ at }: { at: Date | null }) {
  if (!at) return null;
  const days = Math.floor((Date.now() - new Date(at).getTime()) / DAY);
  if (days >= 14) return null;
  return <div className="note bad">Bank details changed {days === 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`}. Call the ambassador before paying.</div>;
}

const STATUS_WORDS: Record<string, string> = { waiting: 'Waiting', approved: 'Approved, to pay', paid: 'Paid', cancelled: 'Cancelled' };
const STATUS_TAG: Record<string, string> = { waiting: 'warn', approved: 'warn', paid: 'ok', cancelled: 'bad' };

export default async function Ambassadors({ searchParams }: { searchParams: Promise<{ tab?: string; e?: string; saved?: string }> }) {
  const admin = await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const lord = isLordAdmin(admin);
  const sp = await searchParams;
  const tab = sp.tab === 'people' ? 'people' : 'pay';
  const commissions = tab === 'pay' ? await q<Commission>(
    `select c.*, j.title job_title, a.code, cu.full_name, a.bank_name, a.account_number, a.account_name, a.bank_changed_at
       from commissions c join service_jobs j on j.id = c.job_id join ambassadors a on a.id = c.ambassador_id join customers cu on cu.id = a.customer_id
      order by array_position(array['approved','waiting','paid','cancelled'], c.status), c.payable_from limit 300`) : [];
  const people = tab === 'people' ? await q<Row>(
    `select a.id, a.code, a.status, a.created_at, cu.full_name, cu.phone, cu.email, a.bank_name, a.account_number, a.account_name, a.bank_changed_at,
            (select count(*)::int from service_leads l where l.ambassador_id = a.id) leads,
            (select coalesce(sum(clicks), 0)::int from ambassador_click_days d where d.ambassador_id = a.id and d.day > current_date - 30) clicks,
            (select count(*)::int from service_leads l where l.ambassador_id = a.id and l.status = 'won') won,
            (select sum(amount_kobo) from commissions c where c.ambassador_id = a.id and c.status in ('waiting','approved')) owed,
            (select sum(amount_kobo) from commissions c where c.ambassador_id = a.id and c.status = 'paid') paid
       from ambassadors a join customers cu on cu.id = a.customer_id order by a.created_at desc limit 500`) : [];
  const now = Date.now();

  return (
    <>
      <h1>Ambassadors</h1>
      <p className="muted">
        Students who introduce service customers. They earn {pct(LABOUR_RATE_BP)} of the labour fee, or {pct(SOLAR_RATE_BP)} of the whole job for solar.
        A commission appears here when a job from their lead is done and paid in full, and can be approved {WAIT_DAYS} days later. {lord ? 'You approve and pay them as a Lord admin.' : 'Only a Lord admin can approve and pay them.'}
      </p>
      {sp.e && <div className="note bad">{sp.e}</div>}
      {sp.saved && <div className="note ok">Saved.</div>}
      <div className="pillbar">
        <Link className={tab === 'pay' ? 'on' : ''} href="/admin/ambassadors">Commissions</Link>
        <Link className={tab === 'people' ? 'on' : ''} href="/admin/ambassadors?tab=people">People</Link>
      </div>

      {tab === 'pay' && (
        <>
          {commissions.length === 0 && <div className="note">No commissions yet. They show when an ambassador&apos;s job is done and fully paid.</div>}
          {commissions.map((c) => {
            const ready = new Date(c.payable_from).getTime() <= now;
            return (
              <details className="card" key={c.id} open={c.status === 'approved' || (c.status === 'waiting' && ready)}>
                <summary>
                  <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{naira(Number(c.amount_kobo))}</strong> to {c.full_name} ({c.code}){' '}
                  <span className={`tag ${STATUS_TAG[c.status]}`}>{STATUS_WORDS[c.status]}</span>
                  <span className="muted"> · {c.job_title}</span>
                </summary>
                <p className="muted" style={{ marginTop: 6 }}>
                  {pct(c.rate_bp)} of {c.rule === 'solar' ? 'the whole solar job' : 'the labour fee'}, {naira(Number(c.basis_kobo))}.{' '}
                  <Link href={`/admin/jobs?open=${c.job_id}&status=done#job-${c.job_id}`}>Open the job</Link>
                  {c.status === 'waiting' && <><br />{ready ? 'The wait is over: it can be approved.' : `Can be approved from ${when(c.payable_from)}.`}</>}
                  {c.approved_at && <><br />Approved {when(c.approved_at)}</>}
                  {c.paid_at && <><br />Paid {when(c.paid_at)}, transfer {c.transfer_ref}</>}
                  {c.note && <><br />Note: {c.note}</>}
                </p>
                {(c.status === 'approved' || c.status === 'waiting') && (
                  <p>Pay to: {c.account_number ? <strong>{c.account_name}, {c.bank_name}, {acct(c.account_number, lord)}</strong> : <span className="tag warn">No bank details yet</span>}</p>
                )}
                {lord && (c.status === 'approved' || (c.status === 'waiting' && ready)) && <BankChanged at={c.bank_changed_at} />}
                {lord && c.status === 'waiting' && ready && (
                  <form action={approveCommission} className="row">
                    <input type="hidden" name="id" value={c.id} />
                    <div><label>Amount (₦), change only if needed</label><input name="amount" inputMode="decimal" defaultValue={Number(c.amount_kobo) / 100} /></div>
                    <div><label>Note</label><input name="note" placeholder="Why the amount changed" /></div>
                    <div style={{ flex: '0 0 auto' }}><button>Approve</button></div>
                  </form>
                )}
                {lord && c.status === 'approved' && (
                  <form action={markCommissionPaid} className="row">
                    <input type="hidden" name="id" value={c.id} />
                    <div><label>Bank transfer reference</label><input name="transfer_ref" required /></div>
                    <div style={{ flex: '0 0 auto' }}><button>Mark as paid</button></div>
                  </form>
                )}
                {lord && (c.status === 'waiting' || c.status === 'approved') && (
                  <details style={{ marginTop: 8 }}>
                    <summary className="muted">Cancel this commission</summary>
                    <form action={cancelCommission} className="row" style={{ marginTop: 6 }}>
                      <input type="hidden" name="id" value={c.id} />
                      <div><label>Why</label><input name="note" required placeholder="Customer was refunded, already our customer…" /></div>
                      <div style={{ flex: '0 0 auto' }}><button className="danger sm">Cancel commission</button></div>
                    </form>
                  </details>
                )}
              </details>
            );
          })}
        </>
      )}

      {tab === 'people' && (
        <>
          {people.length === 0 && <div className="note">Nobody yet. Students join at /earn.</div>}
          {people.length > 0 && (
            <table><thead><tr><th>Name</th><th>Code</th><th>Link opened (30 days)</th><th>Leads</th><th>Won</th><th>Owed</th><th>Paid</th><th>Bank</th><th></th></tr></thead><tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td>{p.full_name}<br /><span className="muted">{p.phone ? `+${p.phone}` : p.email} · joined {when(p.created_at)}</span>{p.status === 'paused' && <> <span className="tag bad">Paused</span></>}</td>
                  <td>{p.code}</td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>{p.clicks}</td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>{p.leads}</td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>{p.won}</td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>{naira(Number(p.owed ?? 0))}</td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>{naira(Number(p.paid ?? 0))}</td>
                  <td>{p.account_number ? `${p.account_name}, ${p.bank_name}, ${acct(p.account_number, lord)}` : <span className="muted">Not given</span>}</td>
                  <td>{lord && (
                    <form action={setAmbassadorStatus}>
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="status" value={p.status === 'active' ? 'paused' : 'active'} />
                      <button className={p.status === 'active' ? 'alt sm' : 'sm'}>{p.status === 'active' ? 'Pause' : 'Turn back on'}</button>
                    </form>
                  )}</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </>
      )}
    </>
  );
}
