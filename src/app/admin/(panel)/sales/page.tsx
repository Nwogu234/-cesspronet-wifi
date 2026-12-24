import { q } from '@/lib/db';
import { currentAdmin, requireAdmin } from '@/lib/auth';
import { naira, normalisePhone, when } from '@/lib/format';
import { modeSql, testMode } from '@/lib/mode';
import { markRefunded, revokeCode } from '../../actions';

const TAG: Record<string, string> = { fulfilled: 'ok', refund_needed: 'bad', refunded: 'warn', failed: 'bad' };

export default async function Sales({ searchParams }: { searchParams: Promise<{ s?: string; all?: string }> }) {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const sp = await searchParams;
  const admin = await currentAdmin();
  const s = (sp.s ?? '').trim();
  const phone = normalisePhone(s);
  const where: string[] = [];
  const params: unknown[] = [];
  const T = modeSql(await testMode());
  where.push(`o.is_test = ${T}`);
  if (s) {
    params.push(s, `%${s}%`, phone ?? s);
    where.push('(c.code = $1 or o.reference ilike $2 or cu.full_name ilike $2 or cu.email ilike $2 or cu.phone = $3)');
  }
  if (!sp.all && !s) where.push(`o.status in ('fulfilled','refund_needed','refunded','failed')`);
  const orders = await q<{ id: string; reference: string; status: string; amount_kobo: number; created_at: Date; paid_at: Date | null;
    full_name: string; phone: string | null; email: string | null; lodge: string; plan: string; code: string | null; code_id: string | null; code_state: string | null }>(
    `select o.id, o.reference, o.status, o.amount_kobo, o.created_at, o.paid_at, cu.full_name, cu.phone, cu.email, l.name lodge, p.name plan,
            c.code, c.id code_id, c.state::text code_state
       from orders o join customers cu on cu.id = o.customer_id join lodges l on l.id = o.lodge_id join plans p on p.id = o.plan_id
       left join codes c on c.id = o.code_id
      ${where.length ? 'where ' + where.join(' and ') : ''}
      order by o.created_at desc limit 200`, params);
  const daily = await q<{ day: string; lodge: string; n: string; total: string }>(
    `select to_char((o.paid_at at time zone 'Africa/Lagos')::date, 'Dy DD Mon') as day, l.name lodge, count(*) n, sum(o.amount_kobo) total
       from orders o join lodges l on l.id = o.lodge_id
      where o.is_test = ${T} and o.status = 'fulfilled' and o.paid_at > now() - interval '7 days'
      group by (o.paid_at at time zone 'Africa/Lagos')::date, l.name order by (o.paid_at at time zone 'Africa/Lagos')::date desc, l.name`);
  return (
    <>
      <h1>Sales</h1>
      <h2>Last 7 days</h2>
      <div className="scroll"><table>
        <thead><tr><th>Day</th><th>Lodge</th><th>Codes sold</th><th>Total</th></tr></thead>
        <tbody>
          {daily.map((d) => <tr key={d.day + d.lodge}><td>{d.day}</td><td>{d.lodge}</td><td>{d.n}</td><td>{naira(Number(d.total))}</td></tr>)}
          {daily.length === 0 && <tr><td colSpan={4}>No sales yet.</td></tr>}
        </tbody>
      </table></div>
      <h2>Orders</h2>
      <form className="row" method="get">
        <div><input name="s" defaultValue={s} placeholder="Search by code, name, email, phone or reference" /></div>
        <div style={{ flex: '0 0 auto' }}><button>Search</button></div>
        <div style={{ flex: '0 0 auto' }}><a href="/admin/sales?all=1">Show unpaid too</a></div>
      </form>
      <div className="scroll" style={{ marginTop: 10 }}><table>
        <thead><tr><th>When</th><th>Customer</th><th>Lodge / plan</th><th>Code</th><th>Amount</th><th>Status</th><th>Reference</th><th></th></tr></thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td>{when(o.paid_at ?? o.created_at)}</td>
              <td>{o.full_name}<br /><span className="muted">{o.email ?? ''}{o.email && o.phone ? ' · ' : ''}{o.phone ?? ''}</span></td>
              <td>{o.lodge}<br /><span className="muted">{o.plan}</span></td>
              <td>{o.status === 'fulfilled' ? o.code : ''}{o.code_state === 'revoked' && <> <span className="tag bad">revoked</span></>}</td>
              <td>{naira(o.amount_kobo)}</td>
              <td><span className={`tag ${TAG[o.status] ?? ''}`}>{o.status.replace('_', ' ')}</span></td>
              <td className="muted">{o.reference}</td>
              <td>
                {o.status === 'fulfilled' && o.code_id && o.code_state !== 'revoked' && (
                  <form action={revokeCode} className="inline">
                    <input type="hidden" name="code_id" value={o.code_id} /><input type="hidden" name="back" value="sales" />
                    <input type="hidden" name="reason" value={`order ${o.reference} cancelled`} />
                    <button className="alt sm">Revoke code</button>
                  </form>
                )}
                {o.status === 'refund_needed' && admin?.role === 'owner' && (
                  <form action={markRefunded} className="inline"><input type="hidden" name="order_id" value={o.id} />
                    <button className="alt sm">I refunded this in Paystack</button></form>
                )}
              </td>
            </tr>
          ))}
          {orders.length === 0 && <tr><td colSpan={8}>Nothing found.</td></tr>}
        </tbody>
      </table></div>
      <p className="muted">Revoking a code marks it dead here and adds it to the list of codes to disable on the router. Refunds are made in the Paystack dashboard, then marked here.</p>
    </>
  );
}
