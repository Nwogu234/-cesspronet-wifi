import { isLordAdmin, requireAdmin } from '@/lib/auth';
import { testMode } from '@/lib/mode';
import { adjustPoints } from '../../ambassador-actions';
import { q } from '@/lib/db';
import { when } from '@/lib/format';

type Row = { id: string; full_name: string; phone: string | null; email: string | null; email_verified_at: Date | null; created_at: Date; orders: string; last_order: Date | null; points: string | null };

export default async function Customers({ searchParams }: { searchParams: Promise<{ s?: string; pts?: string }> }) {
  const admin = await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const sp = await searchParams;
  const s = (sp.s ?? '').trim().slice(0, 80);
  const test = await testMode();
  const digits = s.replace(/\D/g, '');
  const rows = s ? await q<Row>(
    `select c.id, c.full_name, c.phone, c.email, c.email_verified_at, c.created_at,
            (select count(*) from orders o where o.customer_id = c.id and o.status = 'fulfilled' and not o.is_test) orders,
            (select max(o.created_at) from orders o where o.customer_id = c.id and o.status = 'fulfilled' and not o.is_test) last_order,
            (select sum(l.remaining) from point_lots l where l.customer_id = c.id and l.is_test = $3 and l.remaining > 0 and l.expires_at > now()) points
       from customers c
      where c.full_name ilike $1 or c.email ilike $1 or ($2 <> '' and (coalesce(c.phone, '') like '%' || $2 || '%' or coalesce(c.phone, '') like '%' || ltrim($2, '0') || '%'))
      order by c.created_at desc limit 30`, [`%${s}%`, digits, test]) : [];
  return (
    <>
      <h1>Customers</h1>
      <p className="muted">Find a customer by name, email or phone number. Customers reset forgotten passwords themselves by email.</p>
      <form className="row card" style={{ alignItems: 'end' }}>
        <div><label>Phone, name or email</label><input name="s" defaultValue={s} placeholder="08012345678" /></div>
        <div style={{ flex: '0 0 auto' }}><button>Search</button></div>
      </form>
      {sp.pts && <div className="note">{sp.pts}</div>}
      {s && rows.length === 0 && <div className="note">No customer found.</div>}
      {rows.map((c) => (
        <div className="card" key={c.id}>
          <strong>{c.full_name}</strong> {c.phone && <span className="muted">· +{c.phone}</span>}
          <div className="muted">
            {c.email ? <>{c.email} {c.email_verified_at ? <span className="tag ok">confirmed</span> : <span className="tag warn">not confirmed</span>}</> : 'No email'}
            <br />Joined {when(c.created_at)} · {Number(c.orders)} plan{Number(c.orders) === 1 ? '' : 's'} bought{c.last_order ? `, last ${when(c.last_order)}` : ''}
            <br />{Number(c.points ?? 0).toLocaleString()} CessPoints{test ? ' (test points)' : ''}
          </div>
          {isLordAdmin(admin) && (
            <details style={{ marginTop: 8 }}>
              <summary className="muted">Add or take away points</summary>
              <form action={adjustPoints} className="row" style={{ marginTop: 6 }}>
                <input type="hidden" name="customer_id" value={c.id} />
                <input type="hidden" name="s" value={s} />
                <div><label>Points (minus to take away)</label><input name="points" type="number" step="1" required placeholder="200 or -200" /></div>
                <div><label>Reason, shown to the customer</label><input name="note" required maxLength={300} placeholder="Sorry for the outage on 3 Jan" /></div>
                <div style={{ flex: '0 0 auto' }}><button className="alt sm">Save</button></div>
              </form>
            </details>
          )}
        </div>
      ))}
    </>
  );
}
