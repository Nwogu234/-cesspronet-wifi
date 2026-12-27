import { one, q } from '@/lib/db';
import { requireOwner } from '@/lib/auth';
import { naira, when } from '@/lib/format';
import { modeSql, testMode } from '@/lib/mode';
import { maskCode } from '@/lib/code-check';
import { settleFlag } from '../../activity-actions';

// Activity: everything staff, customers and routers did, newest first, plus the router code check.
// Lord admins only. Codes are shown masked to the last two characters. The code check (flags) shows only to
// people with "Security alerts" switched on (CLEMENCE chose herself only, 27 Dec 2026), like its emails.

const UUID = /^[0-9a-f-]{36}$/;
const TYPES: Record<string, { label: string; tag: string }> = {
  sale: { label: 'Sale', tag: 'ok' }, refund: { label: 'Refund', tag: 'bad' }, router: { label: 'Router', tag: '' },
  codes: { label: 'Codes', tag: '' }, points: { label: 'Points', tag: 'warn' }, sign_in: { label: 'Sign-in', tag: '' },
  team: { label: 'Team', tag: '' }, flag: { label: 'No sale', tag: 'bad' }, settings: { label: 'Settings', tag: '' },
  money: { label: 'Commission', tag: 'warn' }, notice: { label: 'Notice', tag: '' },
};
const LOG_TYPE: Record<string, string> = {
  sign_in: 'sign_in', codes_upload: 'codes', codes_revoke: 'codes', codes_expire: 'codes', refund: 'refund', plan: 'settings',
  lodge: 'settings', test_mode: 'settings', points: 'points', commission: 'money', ambassador: 'money', lead: 'money', job: 'money',
  team: 'team', notice: 'notice', code_flag: 'flag',
};

type Row = { at: Date; source: string; kind: string; admin_id: string | null; who: string | null; lodge: string | null; summary: string | null; detail: Record<string, unknown> | null };

function commandText(kind: string, p: Record<string, unknown>, status: string): string {
  const name = typeof p.name === 'string' ? maskCode(p.name) : '';
  const tail = status === 'done' ? '' : status === 'failed' ? ' (failed)' : status === 'cancelled' ? ' (cancelled)' : ` (${status.replace('_', ' ')})`;
  switch (kind) {
    case 'create_users': { const n = Array.isArray(p.names) ? p.names.length : 0; return `Made ${n} ${p.plan ?? ''} code${n === 1 ? '' : 's'} on the router${tail}`; }
    case 'top_up': return `Top-up on ${name}:${Number(p.add_mb) ? ` +${p.add_mb} MB` : ''}${Number(p.add_minutes) ? ` +${Math.round(Number(p.add_minutes) / 60)} h` : ''}${tail}`;
    case 'disable_user': return `Switched off ${name}${tail}`;
    case 'enable_user': return `Switched on ${name}${tail}`;
    case 'kick': return `Disconnected ${name}${tail}`;
    case 'backup_pull': return `Router backup${tail}`;
    default: return `Router change: ${kind.replace('_', ' ')}${tail}`;
  }
}

export default async function Activity({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireOwner(); // auth: checked in the page itself; the layout check alone can be skipped
  const sp = await searchParams;
  const sec = (await one<{ sec: boolean }>('select gets_security_alerts sec from admins where id = $1', [me.id]))?.sec === true;
  const T = modeSql(await testMode());
  const days = ['1', '7', '30', '90'].includes(sp.days ?? '') ? Number(sp.days) : 7;
  const lodge = UUID.test(sp.lodge ?? '') ? sp.lodge! : '';
  const who = sp.who === 'customer' || sp.who === 'router' || UUID.test(sp.who ?? '') ? sp.who! : '';
  const type = sp.type && TYPES[sp.type] ? sp.type : '';

  const [lodges, people, flags, counts] = await Promise.all([
    q<{ id: string; name: string }>('select id, name from lodges order by name'),
    q<{ id: string; name: string }>(`select a.id, coalesce(c.full_name, a.full_name) name from admins a left join customers c on c.id = a.customer_id order by 2`),
    q<{ id: string; name: string; kind: string; profile: string | null; site_plan: boolean; in_use: boolean; found_at: Date; lodge: string }>(
      `select f.id, f.name, f.kind, f.profile, f.site_plan, f.in_use, f.found_at, l.name lodge
         from code_flags f join lodges l on l.id = f.lodge_id where $1 and f.resolved_at is null order by f.found_at desc limit 100`, [sec]),
    q<{ lodge: string; reporting: boolean; baselined: boolean; older: string; open: string }>(
      `select l.name lodge, r.last_seen_at > now() - interval '75 minutes' reporting, r.codes_baselined_at is not null baselined,
              (select count(*) from router_code_seen s where s.router_id = r.id and s.older) older,
              (select count(*) from code_flags f where f.router_id = r.id and f.resolved_at is null) open
         from routers r join lodges l on l.id = r.lodge_id order by l.name`),
  ]);

  const rows = await q<Row>(
    `select * from (
       select a.at, 'log' source, a.kind, a.admin_id, coalesce(c.full_name, ad.full_name) who, l.name lodge, a.summary, a.detail, a.lodge_id
         from activity_log a left join admins ad on ad.id = a.admin_id left join customers c on c.id = ad.customer_id
         left join lodges l on l.id = a.lodge_id
       union all
       select coalesce(o.paid_at, o.created_at), 'order', o.status::text, null, 'Customer', l.name, p.name, jsonb_build_object('amount', o.amount_kobo), o.lodge_id
         from orders o join lodges l on l.id = o.lodge_id join plans p on p.id = o.plan_id
        where o.is_test = ${T} and o.status in ('fulfilled', 'refund_needed')
       union all
       select rc.requested_at, 'command', rc.kind::text, rc.requested_by, coalesce(c.full_name, ad.full_name), l.name, rc.status::text, rc.payload, r.lodge_id
         from router_commands rc join routers r on r.id = rc.router_id join lodges l on l.id = r.lodge_id
         left join admins ad on ad.id = rc.requested_by left join customers c on c.id = ad.customer_id
       union all
       select f.found_at, 'flag', f.kind, null, 'Router check', l.name, f.profile, jsonb_build_object('name', f.name, 'site_plan', f.site_plan), f.lodge_id
         from code_flags f join lodges l on l.id = f.lodge_id where $4
     ) x
     where x.at > now() - make_interval(days => $1)
       and ($2 = '' or x.lodge_id::text = $2)
       and ($3 = '' or ($3 = 'customer' and x.source = 'order') or ($3 = 'router' and x.source = 'flag') or x.admin_id::text = $3)
       and ($4 or x.kind <> 'code_flag')
     order by x.at desc limit 500`, [days, lodge, who, sec]);

  const view = rows.map((r) => {
    let t = 'settings', text = r.summary ?? '';
    if (r.source === 'log') t = LOG_TYPE[r.kind] ?? 'settings';
    else if (r.source === 'order') { t = r.kind === 'fulfilled' ? 'sale' : 'refund'; text = `${r.summary}, ${naira(Number(r.detail?.amount ?? 0))}${r.kind === 'fulfilled' ? ' paid' : ', needs a refund'}`; }
    else if (r.source === 'command') { t = r.kind === 'create_users' ? 'codes' : 'router'; text = commandText(r.kind, r.detail ?? {}, r.summary ?? ''); }
    else if (r.source === 'flag') {
      t = 'flag';
      const n = maskCode(String(r.detail?.name ?? ''));
      text = r.kind === 'used_unsold' ? `${n} used, never sold` : r.detail?.site_plan ? `${n} made on router, not in site (${r.summary})` : `${n} new old-style code (${r.summary ?? 'no profile'})`;
    }
    return { ...r, t, text };
  }).filter((r) => !type || r.t === type);

  const sel = (name: string, value: string, opts: [string, string][]) => (
    <select name={name} defaultValue={value}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  );

  return (
    <>
      <h1>Activity</h1>
      {sp.e && <p className="err">{sp.e}</p>}
      {sp.saved && <p className="ok">Saved.</p>}

      {sec && <>
      <h2>{flags.length ? `Codes with no sale: ${flags.length}` : 'Codes with no sale: none'}</h2>
      {flags.length > 0 && (
        <div className="scroll"><table>
          <thead><tr><th>Found</th><th>Lodge</th><th>Code</th><th>What we saw</th><th></th></tr></thead>
          <tbody>
            {flags.map((f) => (
              <tr key={f.id}>
                <td>{when(f.found_at)}</td>
                <td>{f.lodge}</td>
                <td><details><summary>{maskCode(f.name)}</summary><code>{f.name}</code></details></td>
                <td>
                  <span className={`tag ${f.kind === 'used_unsold' || f.site_plan ? 'bad' : 'warn'}`}>
                    {f.kind === 'used_unsold' ? 'Used, never sold' : f.site_plan ? 'Made on router, not in site' : 'New old-style code'}
                  </span>{' '}{f.profile ?? ''}{f.in_use ? ', in use' : ''}
                </td>
                <td>
                  <form action={settleFlag} className="inline">
                    <input type="hidden" name="id" value={f.id} />
                    <input name="reason" placeholder="Why it's fine" maxLength={300} required style={{ width: 160 }} />
                    <button className="alt sm">It&apos;s fine</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <p className="muted">Checked at each router report. Codes already on a router at the first check count as older and are not flagged.</p>

      <h2>Router check</h2>
      <div className="scroll"><table>
        <thead><tr><th>Lodge</th><th>Reporting</th><th>Older codes</th><th>Open flags</th></tr></thead>
        <tbody>
          {counts.map((c) => (
            <tr key={c.lodge}>
              <td>{c.lodge}</td>
              <td>{c.reporting ? <span className="tag ok">Yes</span> : <span className="tag bad">No</span>}</td>
              <td>{c.baselined ? c.older : 'first check pending'}</td>
              <td>{Number(c.open) ? <span className="tag bad">{c.open}</span> : '0'}</td>
            </tr>
          ))}
          {counts.length === 0 && <tr><td colSpan={4}>No routers in the panel yet.</td></tr>}
        </tbody>
      </table></div>
      </>}

      <h2>Everything that happened</h2>
      <form className="row" method="get">
        <div>{sel('who', who, [['', 'All people'], ['customer', 'Customers'], ...(sec ? [['router', 'Router check']] as [string, string][] : []), ...people.map((p) => [p.id, p.name] as [string, string])])}</div>
        <div>{sel('lodge', lodge, [['', 'All lodges'], ...lodges.map((l) => [l.id, l.name] as [string, string])])}</div>
        <div>{sel('type', type, [['', 'All types'], ...Object.entries(TYPES).filter(([k]) => sec || k !== 'flag').map(([k, v]) => [k, v.label] as [string, string])])}</div>
        <div>{sel('days', String(days), [['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']])}</div>
        <div style={{ flex: '0 0 auto' }}><button>Show</button></div>
      </form>
      <div className="scroll" style={{ marginTop: 10 }}><table>
        <thead><tr><th>When</th><th>Who</th><th>Type</th><th>Lodge</th><th>What</th></tr></thead>
        <tbody>
          {view.map((r, i) => (
            <tr key={i}>
              <td>{when(r.at)}</td>
              <td>{r.who ?? 'Someone removed'}</td>
              <td><span className={`tag ${TYPES[r.t]?.tag ?? ''}`}>{TYPES[r.t]?.label ?? r.t}</span></td>
              <td>{r.lodge ?? ''}</td>
              <td>{r.text}</td>
            </tr>
          ))}
          {view.length === 0 && <tr><td colSpan={5}>Nothing in this time.</td></tr>}
        </tbody>
      </table></div>
      <p className="muted">Shows up to 500 rows. Staff actions are recorded from today; sales and router actions go further back.</p>
    </>
  );
}
