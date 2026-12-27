import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isLordAdmin, requireAdmin } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { ago, naira, when } from '@/lib/format';
import { testMode } from '@/lib/mode';
import { ordersForCustomer } from '@/lib/orders';
import { balance, mainLodge } from '@/lib/points';
import { UsagePanel, usageOf, usageShort } from '@/app/my-plan/usage';
import { adjustPoints, setMainLodge } from '../../../ambassador-actions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Customer = { id: string; full_name: string; phone: string | null; email: string | null; email_verified_at: Date | null; created_at: Date;
  password_changed_at: Date | null; email_alerts: boolean; email_promos: boolean; alerts_on: number; is_staff: boolean;
  amb_code: string | null; amb_status: string | null };
type PointRow = { at: Date; what: string; points: number; note: string | null; expires_at: Date | null; remaining: number | null };
type Session = { user_name: string; lodge_id: string; lodge: string; uptime_seconds: string | null; bytes: string; mac: string | null };

function size(bytes: number | string | null): string {
  const b = Number(bytes ?? 0);
  return b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} KB`;
}

/** One WiFi user: who they are, what they bought, how much is left, and where they are online now. */
export default async function UserPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; pts?: string }> }) {
  const admin = await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const test = await testMode();
  const c = await one<Customer>(
    `select c.id, c.full_name, c.phone, c.email, c.email_verified_at, c.created_at, c.password_changed_at, c.email_alerts, c.email_promos,
            (select count(*)::int from push_subscriptions p where p.customer_id = c.id) alerts_on,
            exists (select 1 from admins a where a.customer_id = c.id and a.active) is_staff,
            a.code amb_code, a.status amb_status
       from customers c left join ambassadors a on a.customer_id = c.id where c.id = $1`, [id]);
  if (!c) notFound();
  const [orders, points, pointRows, sessions, main, lodges] = await Promise.all([
    ordersForCustomer(id, test),
    balance(id, test),
    q<PointRow>(
      `select created_at at, case source when 'order' then 'Earned from a plan' else 'Added by staff' end what, points, note, expires_at, remaining
         from point_lots where customer_id = $1 and is_test = $2
       union all
       select created_at, case kind when 'reward' then 'Spent on free days' when 'refund' then 'Taken back (refund)' else 'Taken away by staff' end, -points, note, null, null
         from point_spends where customer_id = $1 and is_test = $2
       order by 1 desc limit 30`, [id, test]),
    q<Session>(
      `select rs.user_name, l.id lodge_id, l.name lodge, rs.uptime_seconds::text, (coalesce(rs.bytes_in,0) + coalesce(rs.bytes_out,0))::text bytes, rs.mac
         from orders o join codes k on k.id = o.code_id join lodges l on l.id = o.lodge_id join routers r on r.lodge_id = o.lodge_id
         join router_sessions rs on rs.router_id = r.id and rs.user_name = k.code
        where o.customer_id = $1 and o.status = 'fulfilled' and o.is_test = $2`, [id, test]),
    mainLodge(id, test),
    q<{ id: string; name: string }>(`select id, name from lodges order by name`),
  ]);
  const paid = orders.filter((o) => o.status === 'fulfilled');
  const spent = paid.reduce((n, o) => n + (o.points_spent ? 0 : o.amount_kobo), 0);
  const withUsage = paid.map((o) => ({ o, u: usageOf(o) }));
  const active = withUsage.filter(({ u }) => u.kind === 'active' || u.kind === 'waiting');
  const refunds = orders.filter((o) => o.status !== 'fulfilled');
  const online = new Set(sessions.map((s) => s.user_name));
  const sp = await searchParams;
  const tab = ['history', 'points', 'account'].includes(sp.tab ?? '') ? sp.tab! : 'now';
  const link = (t: string) => `/admin/users/${id}${t === 'now' ? '' : `?tab=${t}`}`;
  const phone = c.phone ? `+${c.phone}` : null;

  return (
    <>
      <Link href="/admin/users" className="back-link">← All users</Link>
      <div className="router-head">
        <span className={`state-dot ${sessions.length ? 'ok' : ''}`} />
        <h1>{c.full_name}</h1>
        {sessions.length ? <span className="tag ok">Online now</span> : <span className="tag">Offline</span>}
        {c.is_staff && <span className="tag">Staff</span>}
      </div>
      <div className="router-facts">
        {phone && <span><a href={`tel:${phone}`}>{phone}</a> · <a href={`https://wa.me/${c.phone}`} target="_blank" rel="noopener noreferrer">WhatsApp</a></span>}
        {c.email && <span>{c.email} {c.email_verified_at ? <span className="tag ok">confirmed</span> : <span className="tag warn">not confirmed</span>}</span>}
        <span>Joined <b>{when(c.created_at)}</b></span>
      </div>

      <div className="kpis">
        <div className="card kpi"><div className="muted">Plans running</div><div className="price">{active.length}</div><div className="muted">{paid.length} bought in all</div></div>
        <div className="card kpi"><div className="muted">Spent</div><div className="price">{naira(spent)}</div><div className="muted">{paid.filter((o) => o.points_spent).length} paid with points</div></div>
        <div className="card kpi"><div className="muted">CessPoints</div><div className="price">{points.points.toLocaleString('en-NG')}</div>
          <div className="muted">{points.next_expiry ? `${points.next_expiry_points} expire ${when(points.next_expiry)}` : 'None expiring'}</div></div>
        <div className="card kpi"><div className="muted">Ambassador</div><div className="price" style={{ fontSize: '1.15rem', paddingTop: 6 }}>{c.amb_code ?? 'No'}</div>
          <div className="muted">{c.amb_code ? <Link href="/admin/ambassadors">{c.amb_status === 'paused' ? 'Paused' : 'Active'} · see payouts</Link> : 'Not signed up'}</div></div>
      </div>

      <nav className="page-tabs" aria-label="User sections">
        {[['now', 'Right now', active.length], ['history', 'All plans', paid.length + refunds.length], ['points', 'Points', undefined], ['account', 'Account', undefined]].map(([k, label, n]) => (
          <Link key={k as string} href={link(k as string)} className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined}>
            {label}{n ? <span className="count">{n}</span> : null}
          </Link>
        ))}
      </nav>

      {tab === 'now' && (
        <>
          {sessions.length > 0 && (
            <div className="scroll" style={{ marginBottom: 14 }}><table>
              <thead><tr><th>Online with</th><th>Lodge</th><th>For</th><th>Used this session</th><th></th></tr></thead>
              <tbody>{sessions.map((s) => (
                <tr key={s.user_name + s.mac}>
                  <td><strong>{s.user_name}</strong></td><td>{s.lodge}</td>
                  <td>{Math.round(Number(s.uptime_seconds ?? 0) / 60)} min</td><td>{size(s.bytes)}</td>
                  <td className="actions-cell"><Link className="btn alt sm" href={`/admin/routers/${s.lodge_id}`}>Open router</Link></td>
                </tr>))}
              </tbody>
            </table></div>
          )}
          {active.length === 0 && <div className="card"><p style={{ margin: 0 }}>No plan running right now.</p>
            {paid[0] && <p className="muted" style={{ marginBottom: 0 }}>Last plan: {paid[0].plan_name} at {paid[0].lodge_name}, {usageShort(usageOf(paid[0])) ?? 'bought'} ({ago(paid[0].created_at)}).</p>}</div>}
          <div className="user-plans">
            {active.map(({ o, u }) => (
              <div className="card" key={o.id}>
                <div className="lodge-tile-top"><span>{o.plan_name}</span>{o.code && online.has(o.code) ? <span className="tag ok">Online</span> : <span className="tag">{u.kind === 'waiting' ? 'Not started' : 'Active'}</span>}</div>
                <p className="muted" style={{ margin: '4px 0 10px' }}>{o.lodge_name} · code <b>{o.code}</b> · bought {when(o.created_at)}</p>
                <UsagePanel u={u} />
                {o.code && <p style={{ marginBottom: 0 }}><Link className="btn alt sm" href={`/admin/routers/${o.lodge_id}?tab=codes&q=${encodeURIComponent(o.code)}`}>Top up or disable on the router</Link></p>}
              </div>
            ))}
          </div>
        </>
      )}

      {tab === 'history' && (
        <div className="scroll"><table>
          <thead><tr><th>Plan</th><th>Lodge</th><th>Code</th><th>Paid</th><th>When</th><th>State</th></tr></thead>
          <tbody>
            {orders.map((o) => {
              const u = o.status === 'fulfilled' ? usageShort(usageOf(o)) : null;
              return (
                <tr key={o.id}>
                  <td><strong>{o.plan_name}</strong></td><td>{o.lodge_name}</td><td>{o.code ?? <span className="muted">–</span>}</td>
                  <td>{o.points_spent ? `${o.points_spent.toLocaleString('en-NG')} points` : naira(o.amount_kobo)}</td>
                  <td>{when(o.created_at)}<div className="muted"><code>{o.reference}</code></div></td>
                  <td>{o.status === 'refund_needed' ? <span className="tag bad">Refund needed</span> : o.status === 'refunded' ? <span className="tag">Refunded</span> : u ?? <span className="muted">No usage yet</span>}</td>
                </tr>
              );
            })}
            {orders.length === 0 && <tr><td colSpan={6}>No plans bought{test ? ' in test mode' : ''}.</td></tr>}
          </tbody>
        </table></div>
      )}

      {tab === 'points' && (
        <>
          {sp.pts && <div className="note">{sp.pts}</div>}
          <p className="muted">{points.points.toLocaleString('en-NG')} CessPoints now{test ? ' (test points)' : ''}. Each lot lasts 90 days.</p>
          <p className="muted">Main lodge (points only work here): <strong>{main?.name ?? 'none yet, set by their first plan'}</strong>{main && !main.set_by_staff ? ' (first plan)' : ''}.</p>
          <div className="scroll"><table>
            <thead><tr><th>What</th><th>Points</th><th>When</th><th>Left</th><th>Reason</th></tr></thead>
            <tbody>
              {pointRows.map((p, i) => (
                <tr key={i}>
                  <td><strong>{p.what}</strong></td>
                  <td style={{ color: p.points < 0 ? 'var(--bad)' : 'var(--ok)' }}>{p.points > 0 ? '+' : ''}{p.points.toLocaleString('en-NG')}</td>
                  <td>{when(p.at)}</td>
                  <td>{p.remaining === null ? <span className="muted">–</span> : p.expires_at && new Date(p.expires_at) < new Date() ? <span className="muted">Expired</span> : `${p.remaining} until ${when(p.expires_at)}`}</td>
                  <td>{p.note ?? <span className="muted">–</span>}</td>
                </tr>
              ))}
              {pointRows.length === 0 && <tr><td colSpan={5}>No points yet.</td></tr>}
            </tbody>
          </table></div>
          {isLordAdmin(admin) && (
            <form action={adjustPoints} className="card" style={{ maxWidth: 560 }}>
              <h2>Add or take away points</h2>
              <input type="hidden" name="customer_id" value={c.id} />
              <label>Points (minus to take away)</label><input name="points" type="number" step="1" required placeholder="200 or -200" />
              <label>Reason, shown to the user</label><input name="note" required maxLength={300} placeholder="Sorry for the outage on 3 Jan…" />
              <p style={{ marginBottom: 0 }}><button className="alt">Save points</button></p>
            </form>
          )}
          {isLordAdmin(admin) && (
            <form action={setMainLodge} className="card" style={{ maxWidth: 560 }}>
              <h2>Main lodge</h2>
              <input type="hidden" name="customer_id" value={c.id} />
              <label>Points only work at</label>
              <select name="lodge_id" defaultValue={main?.set_by_staff ? main.id : ''}>
                <option value="">First lodge they bought at</option>
                {lodges.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <p style={{ marginBottom: 0 }}><button className="alt">Save main lodge</button></p>
            </form>
          )}
        </>
      )}

      {tab === 'account' && (
        <div className="card" style={{ maxWidth: 640 }}>
          <div className="scroll" style={{ boxShadow: 'none' }}><table><tbody>
            <tr><th>Name</th><td>{c.full_name}</td></tr>
            <tr><th>Phone</th><td>{phone ?? '–'}</td></tr>
            <tr><th>Email</th><td>{c.email ?? '–'} {c.email && (c.email_verified_at ? <span className="tag ok">confirmed</span> : <span className="tag warn">not confirmed</span>)}</td></tr>
            <tr><th>Joined</th><td>{when(c.created_at)}</td></tr>
            <tr><th>Password last changed</th><td>{c.password_changed_at ? when(c.password_changed_at) : 'Never (still the one they signed up with)'}</td></tr>
            <tr><th>Phone alerts</th><td>{c.alerts_on ? `On (${c.alerts_on} device${c.alerts_on === 1 ? '' : 's'})` : 'Off'}</td></tr>
            <tr><th>Emails</th><td>{c.email_alerts ? 'Plan reminders on' : 'Plan reminders off'} · {c.email_promos ? 'offers on' : 'offers off'}</td></tr>
          </tbody></table></div>
          <p className="muted" style={{ marginBottom: 0 }}>Forgot password? They use &quot;Forgot password&quot; on the log-in page{c.email ? '' : ' (needs an email first)'}.</p>
        </div>
      )}
    </>
  );
}
