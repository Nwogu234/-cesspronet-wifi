import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { ago, when } from '@/lib/format';
import { flagWatching } from '@/lib/router-flags';
import { TOKEN_COOKIE } from '@/lib/routers';
import { currentJoin } from '@/lib/router-joins';
import { JOIN_SLUG_SQL, routerLoginUrl } from '@/lib/router-login';
import { RefreshButton, RouterStatus, StatusCheck } from '../../status-check';
import { JoinCard, RemoveRouter } from './join-card';
import { backupNow, cancelCommand, confirmCommand, createCodes, issueAgentToken, topUp, userAction } from '../../../router-actions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Router = { id: string; last_seen_at: Date | null; online: boolean; identity: string | null; routeros_version: string | null; board: string | null;
  uptime_seconds: string | null; cpu_load: number | null; clock_skew_seconds: number | null; active_sessions: number | null; has_token: boolean; token_created_at: Date | null; backup_failures: number; last_backup_error: string | null };
type User = { name: string; profile: string | null; comment: string | null; disabled: boolean; used: string; limit_bytes_total: string | null;
  activated_at: Date | null; expires_at: Date | null; seconds_left: number | null; connected: boolean };
type Session = { user_name: string; mac: string | null; address: string | null; uptime_seconds: string | null; bytes: string };
type Cmd = { id: string; kind: string; payload: { name?: string; names?: string[]; batch?: string; add_mb?: number; add_minutes?: number; service?: string; action?: string; range?: string };
  status: string; requested_at: Date; done_at: Date | null; result: unknown; by: string };

function size(bytes: number | string | null): string {
  const b = Number(bytes ?? 0);
  if (b >= 1e9) return `${(b / 1e9).toFixed(2)} GB`;
  if (b >= 1e6) return `${(b / 1e6).toFixed(0)} MB`;
  return `${Math.round(b / 1e3)} KB`;
}
function span(seconds: number | string | null): string {
  const s = Math.max(0, Number(seconds ?? 0));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
const KIND: Record<string, string> = { create_users: 'Create codes', top_up: 'Top up', disable_user: 'Disable', enable_user: 'Enable', kick: 'End session', service_set: 'Router service', backup_pull: 'Backup' };

export default async function RouterPage({ params, searchParams }: { params: Promise<{ lodge: string }>; searchParams: Promise<{ e?: string; ok?: string; q?: string; tab?: string }> }) {
  const admin = await requireAdmin();
  const { lodge: lodgeId } = await params;
  const sp = await searchParams;
  if (!UUID.test(lodgeId)) notFound();
  const lodge = await one<{ name: string; join_slug: string | null }>(`select l.name, ${JOIN_SLUG_SQL} join_slug from lodges l where l.id = $1`, [lodgeId]);
  if (!lodge) notFound();
  const owner = admin.role === 'owner';
  const token = owner ? (await cookies()).get(TOKEN_COOKIE)?.value : undefined;
  const r = await one<Router & { agent_token_hash: string | null }>(
    `select id, agent_token_hash, last_seen_at, coalesce(last_seen_at > now() - interval '5 minutes', false) online, identity, routeros_version, board, uptime_seconds,
            cpu_load, clock_skew_seconds, active_sessions, agent_token_hash is not null has_token, token_created_at, backup_failures, last_backup_error
       from routers where lodge_id = $1`, [lodgeId]);
  // While this page is open, the router sends a fresh report at its next check (about every 30 seconds).
  await flagWatching(r?.agent_token_hash ?? null);
  const search = (sp.q ?? '').trim().slice(0, 64);
  const [users, sessions, cmds, plans] = r ? await Promise.all([
    q<User>(
      `select u.name, u.profile, u.comment, u.disabled, (u.bytes_in + u.bytes_out)::text used, u.limit_bytes_total::text,
              u.activated_at, u.expires_at,
              case when u.expires_at is null then null
                   else extract(epoch from (u.expires_at - (now() + make_interval(secs => coalesce($2, 0)))))::int end seconds_left,
              exists (select 1 from router_sessions s where s.router_id = u.router_id and s.user_name = u.name) connected
         from router_users u where u.router_id = $1 and ($3 = '' or u.name ilike '%' || $3 || '%')
        order by connected desc, u.activated_at desc nulls last, u.name limit 100`, [r.id, r.clock_skew_seconds, search]),
    q<Session>(`select user_name, mac, address, uptime_seconds::text, (coalesce(bytes_in,0) + coalesce(bytes_out,0))::text bytes
                  from router_sessions where router_id = $1 order by user_name`, [r.id]),
    q<Cmd>(`select c.id, c.kind::text, c.payload, c.status::text, c.requested_at, c.done_at, c.result, coalesce(a.full_name, 'CessPoints (automatic)') by
              from router_commands c left join admins a on a.id = c.requested_by where c.router_id = $1 order by c.requested_at desc limit 50`, [r.id]),
    q<{ id: string; name: string }>('select id, name from plans where lodge_id = $1 and (active or voucher_days is not null) order by sort_order, name', [lodgeId]),
  ]) : [[], [], [], await q<{ id: string; name: string }>('select id, name from plans where lodge_id = $1 and (active or voucher_days is not null) order by sort_order, name', [lodgeId])];
  const reporting = !!r?.has_token;
  // Lord admins only; Cloudflare also checks the email before the router's own login shows.
  const loginUrl = owner && reporting ? routerLoginUrl(lodge.name, lodge.join_slug) : null;
  const join = owner ? await currentJoin(lodgeId) : null;
  // Add router shows while the lodge has no router on the panel, or while a join is going.
  const showJoin = owner && (!!join ? join.status !== 'joined' : !reporting);
  const backups = r ? await q<{ file_name: string; bytes: string; sha256: string; taken_at: Date }>(
    'select file_name, bytes::text, sha256, taken_at from router_backups where router_id = $1 order by taken_at desc limit 8', [r.id]) : [];

  const tabs = [
    { key: 'connected', label: 'Online', count: sessions.length },
    { key: 'codes', label: 'Codes', count: users.length === 100 ? '100+' : users.length },
    ...(owner ? [{ key: 'make', label: 'Make codes' }] : []),
    { key: 'history', label: 'History', count: cmds.filter((c) => c.status === 'awaiting_confirm').length || undefined },
    ...(owner ? [{ key: 'settings', label: 'Key' }] : []),
  ] as { key: string; label: string; count?: number | string }[];
  const tab = tabs.some((t) => t.key === sp.tab) ? sp.tab! : 'connected';
  const link = (key: string) => `/admin/routers/${lodgeId}${key === 'connected' ? '' : `?tab=${key}`}`;

  return (
    <>
      <Link href="/admin/routers" className="back-link">← All routers</Link>
      <StatusCheck waiting={reporting && !r!.online ? 1 : 0}>
      <div className="router-head">
        <RouterStatus connected={reporting} fresh={!!r?.online} as="dot" />
        <h1>{lodge.name}</h1>
        <RouterStatus connected={reporting} fresh={!!r?.online} />
      </div>
      <div className="router-facts">
        <span><b>{r?.active_sessions ?? 0}</b> online now</span>
        <span>Report <b title={when(r?.last_seen_at ?? null)}>{ago(r?.last_seen_at ?? null)}</b></span>
        {r?.clock_skew_seconds != null && Math.abs(r.clock_skew_seconds) > 120 && <span className="tag warn">Clock {Math.round(r.clock_skew_seconds / 60)} min off</span>}
      </div>
      {(loginUrl || reporting) && (
        <div className="router-actions">
          {loginUrl && <a href={loginUrl} target="_blank" rel="noopener noreferrer" className="btn sm">Open router login ↗</a>}
          {reporting && <RefreshButton />}
        </div>
      )}
      {r?.identity && (
        <details className="router-more">
          <summary>Router details</summary>
          <div className="router-facts">
            <span>{[r.board, r.routeros_version && `RouterOS ${r.routeros_version}`].filter(Boolean).join(' · ')}</span>
            {r.uptime_seconds && <span>Up {span(r.uptime_seconds)}</span>}
            {r.cpu_load != null && <span>CPU {r.cpu_load}%</span>}
          </div>
        </details>
      )}
      </StatusCheck>

      {sp.e && <div className="note bad">{sp.e}</div>}
      {sp.ok && <div className="note ok">{sp.ok}</div>}

      {showJoin && <JoinCard lodgeId={lodgeId} join={join} />}

      <nav className="page-tabs" aria-label="Router sections">
        {tabs.map((t) => (
          <Link key={t.key} href={link(t.key)} className={tab === t.key ? 'on' : ''} aria-current={tab === t.key ? 'page' : undefined}>
            {t.label}{t.count !== undefined && t.count !== 0 ? <span className="count">{t.count}</span> : null}
          </Link>
        ))}
      </nav>

      {!owner && (tab === 'connected' || tab === 'codes') && <div className="note">Only a Lord admin can change things here.</div>}

      {tab === 'connected' && (
        <div className="scroll"><table>
          <thead><tr><th>Code</th><th>Device</th><th>Online for</th><th>Used this session</th>{owner && <th></th>}</tr></thead>
          <tbody>
            {sessions.map((s) => (
              <tr key={s.user_name + s.mac}>
                <td><strong>{s.user_name}</strong></td><td className="muted">{s.mac}</td><td>{span(s.uptime_seconds)}</td><td>{size(s.bytes)}</td>
                {owner && <td className="actions-cell"><form action={userAction}><input type="hidden" name="lodge_id" value={lodgeId} />
                  <input type="hidden" name="name" value={s.user_name} /><input type="hidden" name="kind" value="kick" />
                  <button className="alt sm">End session</button></form></td>}
              </tr>
            ))}
            {sessions.length === 0 && <tr><td colSpan={5}>Nobody connected{reporting ? '' : ' (router not reporting yet)'}.</td></tr>}
          </tbody>
        </table></div>
      )}

      {tab === 'codes' && (
        <>
          <form className="toolbar" method="get">
            <input type="hidden" name="tab" value="codes" />
            <input name="q" defaultValue={search} placeholder="Find a code, e.g. CP00012…" aria-label="Find a code" autoComplete="off" spellCheck={false} /> <button className="sm">Find</button>
            {search && <Link href={link('codes')} className="muted">Clear</Link>}
          </form>
          <div className="scroll"><table>
            <thead><tr><th>Code</th><th>Plan</th><th>Data left</th><th>Time left</th><th>State</th>{owner && <th></th>}</tr></thead>
            <tbody>
              {users.map((u) => {
                const done = /;DONE\b/.test(u.comment ?? '');
                const left = u.limit_bytes_total ? Number(u.limit_bytes_total) - Number(u.used) : null;
                return (
                  <tr key={u.name}>
                    <td><strong>{u.name}</strong></td><td>{u.profile}</td>
                    <td>{left === null ? <span className="muted">Unlimited · {size(u.used)} used</span> : `${size(Math.max(0, left))} of ${size(u.limit_bytes_total)}`}</td>
                    <td>{done ? '0' : u.seconds_left === null ? <span className="muted">{u.activated_at ? '–' : 'Not used yet'}</span> : span(u.seconds_left)}</td>
                    <td>{done ? <span className="tag">Expired</span> : u.disabled ? <span className="tag bad">Disabled</span> : u.connected ? <span className="tag ok">Online</span> : u.activated_at ? <span className="tag">In use</span> : <span className="tag">Unused</span>}</td>
                    {owner && <td className="actions-cell">
                      <details><summary className="btn alt sm">Top up</summary>
                        <form action={topUp} className="card" style={{ margin: '8px 0 0', padding: 14 }}><input type="hidden" name="lodge_id" value={lodgeId} /><input type="hidden" name="name" value={u.name} />
                          <label>Add MB</label><input name="add_mb" type="number" min="0" max="100000" defaultValue="0" />
                          <label>Add hours</label><input name="add_hours" type="number" min="0" max="744" defaultValue="0" />
                          <p style={{ marginBottom: 0 }}><button className="sm">Send top-up</button></p></form></details>
                      <form action={userAction}><input type="hidden" name="lodge_id" value={lodgeId} /><input type="hidden" name="name" value={u.name} />
                        <input type="hidden" name="kind" value={u.disabled ? 'enable_user' : 'disable_user'} /><button className={u.disabled ? 'alt sm' : 'danger sm'}>{u.disabled ? 'Enable' : 'Disable'}</button></form>
                    </td>}
                  </tr>
                );
              })}
              {users.length === 0 && <tr><td colSpan={6}>{search ? 'No code matches.' : 'No codes reported yet.'}</td></tr>}
            </tbody>
          </table></div>
          {users.length === 100 && <p className="muted">Showing the first 100. Use Find to look up a code.</p>}
        </>
      )}

      {tab === 'make' && owner && (
        <form action={createCodes} className="card" style={{ maxWidth: 560 }}>
          <input type="hidden" name="lodge_id" value={lodgeId} />
          <label>Plan</label><select name="plan_id" required defaultValue=""><option value="" disabled>Choose a plan</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <label>How many (up to 200)</label><input name="count" type="number" min="1" max="200" required />
          <p className="muted">The router makes them, then they go on sale.</p>
          <button>Make codes</button>
        </form>
      )}

      {tab === 'history' && (
        <>
          <h2 style={{ marginTop: 0 }}>Commands sent</h2>
          <div className="scroll"><table>
            <thead><tr><th>When</th><th>What</th><th>Code</th><th>By</th><th>Result</th></tr></thead>
            <tbody>
              {cmds.map((c) => (
                <tr key={c.id}>
                  <td>{when(c.requested_at)}</td><td>{KIND[c.kind] ?? c.kind}</td>
                  <td>{c.kind === 'service_set' ? `${c.payload.action === 'restrict' ? 'Limit' : 'Switch off'} ${c.payload.service}${c.payload.range ? ` to ${c.payload.range === 'mkc' ? "MKController (address from the server's settings)" : 'the tunnel (10.77.0.0/24)'}` : ''}` : c.payload.name ?? (c.payload.names ? `${c.payload.names.length} new (${c.payload.batch})` : '')}
                    {c.kind === 'top_up' && <span className="muted"> +{c.payload.add_mb ?? 0} MB, +{Math.round((c.payload.add_minutes ?? 0) / 60)} h</span>}</td>
                  <td>{c.by}</td>
                  <td className="actions-cell">{c.status === 'done' ? <span className="tag ok">Done {when(c.done_at)}</span>
                    : c.status === 'failed' ? <><span className="tag bad">Failed</span>{typeof c.result === 'string' && <span className="muted"> {c.result}</span>}</>
                    : c.status === 'cancelled' ? <span className="tag">Cancelled</span>
                    : c.status === 'awaiting_confirm' ? <><span className="tag warn">Needs a Lord admin to confirm</span>
                        {owner && <> <form action={confirmCommand}><input type="hidden" name="lodge_id" value={lodgeId} />
                          <input type="hidden" name="id" value={c.id} /> <button className="sm">Confirm</button></form>
                          <form action={cancelCommand}><input type="hidden" name="lodge_id" value={lodgeId} />
                          <input type="hidden" name="id" value={c.id} /> <button className="alt sm">Refuse</button></form></>}</>
                    : <>{c.status === 'sent' ? <span className="tag warn">With the router</span> : <span className="tag">Waiting</span>}
                        {owner && c.status === 'queued' && <> <form action={cancelCommand}><input type="hidden" name="lodge_id" value={lodgeId} />
                          <input type="hidden" name="id" value={c.id} /> <button className="alt sm">Cancel</button></form></>}</>}</td>
                </tr>
              ))}
              {cmds.length === 0 && <tr><td colSpan={5}>No commands yet.</td></tr>}
            </tbody>
          </table></div>

          <h2>Backups</h2>
          <p className="muted">Locked backup every week, last 8 kept.
            {backups.length ? '' : ' None yet.'}{r?.backup_failures ? ` The last ${r.backup_failures} tr${r.backup_failures === 1 ? 'y' : 'ies'} failed: ${r.last_backup_error ?? ''}` : ''}</p>
          {backups.length > 0 && <div className="scroll"><table><thead><tr><th>When</th><th>File</th><th>Size</th><th>Checksum (sha256)</th></tr></thead><tbody>
            {backups.map((b) => <tr key={b.file_name}><td>{when(b.taken_at)}</td><td>{b.file_name}</td><td>{size(b.bytes)}</td><td><code>{b.sha256.slice(0, 16)}…</code></td></tr>)}
          </tbody></table></div>}
          {owner && <form action={backupNow} style={{ marginTop: 12 }}><input type="hidden" name="lodge_id" value={lodgeId} /><button className="alt sm">Backup now</button></form>}
        </>
      )}

      {tab === 'settings' && owner && (
        <div className="card danger-zone" style={{ maxWidth: 640 }}>
          <h2>Router key</h2>
          {token && <div className="note warn"><strong>Copy this key now. It is shown only once:</strong><br /><code style={{ wordBreak: 'break-all' }}>{token}</code></div>}
          <p className="muted">The router reports with this key. {r?.token_created_at ? `Current key made ${when(r.token_created_at)}.` : 'No key yet.'}</p>
          {join?.status === 'joined' ? (
            <p className="muted">This router joined with a join file. The server keeps its key.</p>
          ) : r?.has_token ? (
            <details>
              <summary className="btn alt">Replace router key</summary>
              <div className="note warn">Cuts this router off until the new key is pasted on the server (add-router.py --set-key). Only do it if you can paste it now.</div>
              <form action={issueAgentToken}><input type="hidden" name="lodge_id" value={lodgeId} /><button className="danger">Yes, replace the key now</button></form>
            </details>
          ) : (
            <form action={issueAgentToken}><input type="hidden" name="lodge_id" value={lodgeId} /><button className="alt">Make router key</button></form>
          )}
          {join?.status === 'joined' && <RemoveRouter lodgeId={lodgeId} />}
        </div>
      )}
    </>
  );
}
