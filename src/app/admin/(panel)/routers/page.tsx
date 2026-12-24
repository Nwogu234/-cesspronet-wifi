import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { when } from '@/lib/format';

type Row = { lodge_id: string; lodge: string; active: boolean; last_seen_at: Date | null; online: boolean | null; active_sessions: number | null;
  users: number; routeros_version: string | null; board: string | null; has_token: boolean; queued: number; failed: number };

export default async function Routers() {
  await requireAdmin();
  const rows = await q<Row>(
    `select l.id lodge_id, l.name lodge, l.active, r.last_seen_at, r.last_seen_at > now() - interval '5 minutes' online, r.active_sessions,
            (select count(*)::int from router_users u where u.router_id = r.id) users, r.routeros_version, r.board,
            r.agent_token_hash is not null has_token,
            (select count(*)::int from router_commands c where c.router_id = r.id and c.status in ('queued', 'sent')) queued,
            (select count(*)::int from router_commands c where c.router_id = r.id and c.status = 'failed' and c.done_at > now() - interval '1 day') failed
       from lodges l left join routers r on r.lodge_id = l.id
      order by l.active desc, l.name`);
  return (
    <>
      <h1>Routers</h1>
      <p className="muted">Each lodge router reports here about once a minute: who is connected, how much data and time each code has left, and what happened to the commands you sent.</p>
      <div className="scroll"><table>
        <thead><tr><th>Lodge</th><th>Status</th><th>Last report</th><th>Connected now</th><th>Codes on router</th><th>Waiting commands</th><th>Router</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.lodge_id}>
              <td><Link href={`/admin/routers/${r.lodge_id}`}><strong>{r.lodge}</strong></Link>{!r.active && <> <span className="tag">off</span></>}</td>
              <td>{!r.has_token ? <span className="tag">Not connected yet</span> : r.online ? <span className="tag ok">Online</span> : <span className="tag bad">Not reporting</span>}</td>
              <td>{when(r.last_seen_at) || '–'}</td>
              <td>{r.active_sessions ?? '–'}</td>
              <td>{r.users || '–'}</td>
              <td>{r.queued || '–'}{r.failed ? <> <span className="tag bad">{r.failed} failed today</span></> : null}</td>
              <td className="muted">{[r.board, r.routeros_version && `RouterOS ${r.routeros_version}`].filter(Boolean).join(' · ') || '–'}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
