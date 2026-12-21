import { q } from '@/lib/db';
import { when } from '@/lib/format';
import { ResetLink } from './reset-link';

type Row = { id: string; full_name: string; phone: string; email: string | null; email_verified_at: Date | null; created_at: Date; orders: string; last_order: Date | null };

export default async function Customers({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const s = ((await searchParams).s ?? '').trim().slice(0, 80);
  const digits = s.replace(/\D/g, '');
  const rows = s ? await q<Row>(
    `select c.id, c.full_name, c.phone, c.email, c.email_verified_at, c.created_at,
            (select count(*) from orders o where o.customer_id = c.id and o.status = 'fulfilled') orders,
            (select max(o.created_at) from orders o where o.customer_id = c.id and o.status = 'fulfilled') last_order
       from customers c
      where c.full_name ilike $1 or c.email ilike $1 or ($2 <> '' and (c.phone like '%' || $2 || '%' or c.phone like '%' || ltrim($2, '0') || '%'))
      order by c.created_at desc limit 30`, [`%${s}%`, digits]) : [];
  return (
    <>
      <h1>Customers</h1>
      <p className="muted">Find a customer to help them, for example with a forgotten password when they have no confirmed email.</p>
      <form className="row card" style={{ alignItems: 'end' }}>
        <div><label>Phone, name or email</label><input name="s" defaultValue={s} placeholder="08012345678" /></div>
        <div style={{ flex: '0 0 auto' }}><button>Search</button></div>
      </form>
      {s && rows.length === 0 && <div className="note">No customer found.</div>}
      {rows.map((c) => (
        <div className="card" key={c.id}>
          <strong>{c.full_name}</strong> <span className="muted">· +{c.phone}</span>
          <div className="muted">
            {c.email ? <>{c.email} {c.email_verified_at ? <span className="tag ok">confirmed</span> : <span className="tag warn">not confirmed</span>}</> : 'No email'}
            <br />Joined {when(c.created_at)} · {Number(c.orders)} plan{Number(c.orders) === 1 ? '' : 's'} bought{c.last_order ? `, last ${when(c.last_order)}` : ''}
          </div>
          <div className="note warn" style={{ marginBottom: 10 }}>Before making a reset link, check it is really them: call the phone number on the account, or ask for a recent payment reference.</div>
          <ResetLink id={c.id} />
        </div>
      ))}
    </>
  );
}
