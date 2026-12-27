import { requireAdmin } from '@/lib/auth';
import Link from 'next/link';
import { one, q } from '@/lib/db';
import { naira } from '@/lib/format';
import { modeSql, testMode } from '@/lib/mode';
import { LodgeTiles } from './lodge-tiles';

const n = (v: unknown) => Number(v ?? 0);

export default async function Dashboard() {
  const admin = await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const test = await testMode();
  const T = modeSql(test), stockView = test ? 'plan_stock_test' : 'plan_stock';
  const [today, week, days, stock, refunds, disable, leads, jobs, notices, alerts, customers] = await Promise.all([
    one<{ n: string; total: string | null }>(`select count(*) n, sum(amount_kobo) total from orders
      where is_test = ${T} and status = 'fulfilled' and (paid_at at time zone 'Africa/Lagos')::date = (now() at time zone 'Africa/Lagos')::date`),
    one<{ n: string; total: string | null }>(`select count(*) n, sum(amount_kobo) total from orders
      where is_test = ${T} and status = 'fulfilled' and paid_at > now() - interval '7 days'`),
    q<{ day: string; total: string }>(`select to_char(d, 'Dy') as day, coalesce(sum(o.amount_kobo), 0) total
      from generate_series((now() at time zone 'Africa/Lagos')::date - 6, (now() at time zone 'Africa/Lagos')::date, interval '1 day') d
      left join orders o on o.is_test = ${T} and o.status = 'fulfilled' and (o.paid_at at time zone 'Africa/Lagos')::date = d::date
      group by d order by d`),
    q<{ lodge_name: string; plan_name: string; available: string; low_stock_threshold: number }>(
      `select lodge_name, plan_name, available, low_stock_threshold from ${stockView} where active and available <= low_stock_threshold order by available, lodge_name limit 8`),
    one<{ n: string }>(`select count(*) n from orders where is_test = ${T} and status = 'refund_needed'`),
    one<{ n: string }>(`select count(*) n from disable_tasks t join codes c on c.id = t.code_id where c.is_test = ${T} and t.done_at is null`),
    one<{ n: string }>(`select count(*) n from service_leads where status = 'new'`).catch(() => null),
    one<{ n: string }>(`select count(*) n from service_jobs where status in ('planned','scheduled','in_progress')`).catch(() => null),
    one<{ n: string }>(`select count(*) n from notices where show_on_site and ended_at is null and starts_at <= now() and (ends_at is null or ends_at > now())`),
    one<{ n: string }>(`select count(*) n from push_subscriptions`),
    one<{ n: string; week: string }>(`select count(*) n, count(*) filter (where created_at > now() - interval '7 days') week from customers`),
  ]);
  const max = Math.max(1, ...days.map((d) => n(d.total)));
  const attention = [
    n(refunds?.n) > 0 && { text: `${refunds!.n} paid order${n(refunds!.n) === 1 ? '' : 's'} need a refund`, href: '/admin/sales', tag: 'bad' },
    n(disable?.n) > 0 && { text: `${disable!.n} code${n(disable!.n) === 1 ? '' : 's'} to switch off on the routers`, href: '/admin/disable', tag: 'warn' },
    ...stock.map((s) => ({ text: `${s.lodge_name} · ${s.plan_name}: ${n(s.available) === 0 ? 'sold out' : `${s.available} code${n(s.available) === 1 ? '' : 's'} left`}`, href: '/admin/upload', tag: n(s.available) === 0 ? 'bad' : 'warn' })),
    n(leads?.n) > 0 && { text: `${leads!.n} new service lead${n(leads!.n) === 1 ? '' : 's'}`, href: '/admin/leads', tag: '' },
  ].filter(Boolean) as { text: string; href: string; tag: string }[];

  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Lagos' }).format(new Date()));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <div className="dash-head">
        <h1>{greet}</h1>
        <div className="dash-actions">
          <Link className="btn sm" href="/admin/upload">Upload codes</Link>
          <Link className="btn alt sm" href="/admin/notices#new">New notice</Link>
        </div>
      </div>

      <h2 style={{ marginTop: 8 }}>Lodges</h2>
      <LodgeTiles login={admin.role === 'owner'} />

      <div className="kpis">
        <div className="card kpi"><div className="muted">Sales today</div><div className="price">{naira(n(today?.total))}</div><div className="muted">{n(today?.n)} plan{n(today?.n) === 1 ? '' : 's'} sold</div></div>
        <div className="card kpi"><div className="muted">Last 7 days</div><div className="price">{naira(n(week?.total))}</div><div className="muted">{n(week?.n)} plan{n(week?.n) === 1 ? '' : 's'} sold</div></div>
        <div className="card kpi"><div className="muted">Customers</div><div className="price">{n(customers?.n)}</div><div className="muted">{n(customers?.week)} new this week</div></div>
        <div className="card kpi"><div className="muted">Alerts on</div><div className="price">{n(alerts?.n)}</div><div className="muted">{n(notices?.n)} notice{n(notices?.n) === 1 ? '' : 's'} showing</div></div>
      </div>

      <div className="dash-grid">
        <div className="card">
          <h2>Needs attention</h2>
          {attention.length === 0 && <p className="muted">All clear.</p>}
          <ul className="attn">
            {attention.map((a, i) => <li key={i}><Link href={a.href}><span className={`dot ${a.tag}`} />{a.text}</Link></li>)}
          </ul>
          {n(jobs?.n) > 0 && <p className="muted" style={{ marginBottom: 0 }}>{jobs!.n} service job{n(jobs!.n) === 1 ? '' : 's'} open. <Link href="/admin/jobs">See jobs</Link></p>}
        </div>
        <div className="card">
          <h2>Sales, last 7 days</h2>
          <div className="bars">
            {days.map((d, i) => (
              <div className="bar" key={i} title={naira(n(d.total))}>
                <div className="bar-fill" style={{ height: `${Math.max(2, (n(d.total) / max) * 100)}%` }} />
                <div className="bar-label">{d.day}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
