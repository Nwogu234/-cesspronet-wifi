import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { ago } from '@/lib/format';
import { testMode } from '@/lib/mode';

type Row = { id: string; full_name: string; phone: string | null; email: string | null; email_verified_at: Date | null; created_at: Date;
  plans: number; last_plan: string | null; last_bought: Date | null; online: boolean; matched_code: string | null };

/** WiFi users (customers): find one by name, phone, email or WiFi code, to help them. */
export default async function Users({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const test = await testMode();
  const s = ((await searchParams).s ?? '').trim().slice(0, 80);
  const digits = s.replace(/\D/g, '');
  const code = s.replace(/[^A-Za-z0-9]/g, '').slice(0, 64);
  // $1 = is_test, $2 = name/email pattern, $3 = phone digits, $4 = exact WiFi code. Empty search shows the newest users.
  const rows = await q<Row>(
    `with hits as (
       select c.id, null::text matched_code from customers c
        where $2 = '' or c.full_name ilike $2 or c.email ilike $2
           or ($3 <> '' and length($3) >= 4 and (coalesce(c.phone, '') like '%' || $3 || '%' or coalesce(c.phone, '') like '%' || ltrim($3, '0') || '%'))
       union all
       select o.customer_id, k.code from codes k join orders o on o.id = k.order_id
        where $4 <> '' and k.code = $4 and o.is_test = $1
     )
     select c.id, c.full_name, c.phone, c.email, c.email_verified_at, c.created_at,
            (select count(*)::int from orders o where o.customer_id = c.id and o.status = 'fulfilled' and o.is_test = $1) plans,
            (select p.name || ' · ' || l.name from orders o join plans p on p.id = o.plan_id join lodges l on l.id = o.lodge_id
              where o.customer_id = c.id and o.status = 'fulfilled' and o.is_test = $1 order by o.created_at desc limit 1) last_plan,
            (select max(o.created_at) from orders o where o.customer_id = c.id and o.status = 'fulfilled' and o.is_test = $1) last_bought,
            exists (select 1 from orders o join codes k on k.id = o.code_id join routers r on r.lodge_id = o.lodge_id
                      join router_sessions rs on rs.router_id = r.id and rs.user_name = k.code
                     where o.customer_id = c.id and o.status = 'fulfilled' and o.is_test = $1) online,
            max(h.matched_code) matched_code
       from hits h join customers c on c.id = h.id
      group by c.id
      order by online desc, last_bought desc nulls last, c.created_at desc
      limit 40`, [test, s ? `%${s}%` : '', s ? digits : '', s ? code : '']);

  return (
    <>
      <h1>Users</h1>
      <p className="muted">Everyone with a WiFi account. Search by name, phone, email or the WiFi code they are using, then tap a user to see their plans, time and data left, payments and CessPoints.</p>
      <form className="toolbar" method="get" role="search">
        <input name="s" defaultValue={s} placeholder="Name, phone, email or code…" aria-label="Find a user" autoComplete="off" spellCheck={false} />
        <button className="sm">Search</button>
        {s && <Link href="/admin/users" className="muted">Clear</Link>}
      </form>
      {s ? <p className="muted">{rows.length === 0 ? 'Nobody matches. Try part of the phone number, or the full WiFi code.' : `${rows.length === 40 ? 'First 40' : rows.length} match${rows.length === 1 ? '' : 'es'}`}</p>
         : <p className="muted">Online now first, then the most recent buyers.</p>}
      <div className="scroll"><table>
        <thead><tr><th>User</th><th>Phone</th><th>Plans</th><th>Last plan</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((u) => (
            <tr key={u.id}>
              <td><Link href={`/admin/users/${u.id}`}><strong>{u.full_name}</strong></Link>
                {u.matched_code && <div className="muted">Code {u.matched_code}</div>}</td>
              <td>{u.phone ? `+${u.phone}` : <span className="muted">–</span>}</td>
              <td>{u.plans || <span className="muted">0</span>}</td>
              <td>{u.last_plan ? <>{u.last_plan}<div className="muted">{ago(u.last_bought)}</div></> : <span className="muted">None yet</span>}</td>
              <td>{u.online ? <span className="tag ok">Online now</span> : <span className="tag">Offline</span>}</td>
            </tr>
          ))}
          {rows.length === 0 && !s && <tr><td colSpan={5}>No users yet.</td></tr>}
        </tbody>
      </table></div>
    </>
  );
}
