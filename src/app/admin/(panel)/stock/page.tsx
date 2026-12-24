import { requireAdmin } from '@/lib/auth';
import Link from 'next/link';
import { one, q } from '@/lib/db';
import { naira } from '@/lib/format';
import { modeSql, testMode } from '@/lib/mode';
import { expireBatch } from '../../actions';

export default async function Stock() {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const test = await testMode();
  const T = modeSql(test);
  const stock = await q<{ plan_id: string; lodge_name: string; plan_name: string; active: boolean; low_stock_threshold: number; available: string; held: string; sold: string; dead: string }>(
    `select * from ${test ? 'plan_stock_test' : 'plan_stock'} order by lodge_name, plan_name`);
  const today = await one<{ n: string; total: string | null }>(
    `select count(*) n, sum(amount_kobo) total from orders
      where is_test = ${T} and status = 'fulfilled' and (paid_at at time zone 'Africa/Lagos')::date = (now() at time zone 'Africa/Lagos')::date`);
  const refunds = await one<{ n: string }>(`select count(*) n from orders where is_test = ${T} and status = 'refund_needed'`);
  const todo = await one<{ n: string }>(`select count(*) n from disable_tasks t join codes c on c.id = t.code_id where c.is_test = ${T} and t.done_at is null`);
  const batches = await q<{ lodge_id: string; lodge_name: string; batch: string; unused: string; total: string }>(
    `select c.lodge_id, l.name lodge_name, c.batch, count(*) filter (where c.state = 'unused') unused, count(*) total
       from codes c join lodges l on l.id = c.lodge_id where c.is_test = ${T} group by c.lodge_id, l.name, c.batch
      having count(*) filter (where c.state = 'unused') > 0 order by l.name, c.batch`);
  return (
    <>
      <h1>Stock</h1>
      <div className="grid">
        <div className="card stat"><div className="muted">Sales today</div><div className="price">{naira(Number(today?.total ?? 0))}</div><div className="muted">{today?.n ?? 0} codes sold</div></div>
        <div className="card stat"><div className="muted">Refunds waiting</div><div className="price">{refunds?.n ?? 0}</div><Link href="/admin/sales">See sales</Link></div>
        <div className="card stat"><div className="muted">Codes to disable on routers</div><div className="price">{todo?.n ?? 0}</div><Link href="/admin/disable">See list</Link></div>
      </div>
      <h2>Codes per lodge and plan</h2>
      <div className="scroll"><table>
        <thead><tr><th>Lodge</th><th>Plan</th><th>Available</th><th>In checkout</th><th>Sold</th><th>Dead</th><th></th></tr></thead>
        <tbody>
          {stock.map((s) => {
            const a = Number(s.available);
            return (
              <tr key={s.plan_id}>
                <td>{s.lodge_name}</td><td>{s.plan_name}{!s.active && <> <span className="tag">off</span></>}</td>
                <td><strong>{a}</strong></td><td>{s.held}</td><td>{s.sold}</td><td>{s.dead}</td>
                <td>{a === 0 ? <span className="tag bad">Sold out</span> : a <= s.low_stock_threshold ? <span className="tag warn">Low, upload more</span> : <span className="tag ok">OK</span>}</td>
              </tr>
            );
          })}
          {stock.length === 0 && <tr><td colSpan={7}>No plans yet. Add lodges and plans under Plans.</td></tr>}
        </tbody>
      </table></div>
      <h2 id="batches">Batches with unused codes</h2>
      <p className="muted">If a batch is no longer valid on the router, retire it so its codes are never sold.</p>
      <div className="scroll"><table>
        <thead><tr><th>Lodge</th><th>Batch</th><th>Unused</th><th>Total</th><th></th></tr></thead>
        <tbody>
          {batches.map((b) => (
            <tr key={b.lodge_id + b.batch}>
              <td>{b.lodge_name}</td><td>{b.batch}</td><td>{b.unused}</td><td>{b.total}</td>
              <td><form action={expireBatch} className="inline">
                <input type="hidden" name="lodge_id" value={b.lodge_id} /><input type="hidden" name="batch" value={b.batch} />
                <button className="alt sm">Retire unused</button>
              </form></td>
            </tr>
          ))}
          {batches.length === 0 && <tr><td colSpan={5}>No unused codes.</td></tr>}
        </tbody>
      </table></div>
    </>
  );
}
