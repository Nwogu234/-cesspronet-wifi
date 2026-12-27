import Link from 'next/link';
import { q } from '@/lib/db';
import { ago } from '@/lib/format';
import { JOIN_SLUG_SQL, routerLoginUrl } from '@/lib/router-login';
import { NotReporting, RefreshButton, RouterStatus, StatusCheck } from './status-check';

type Row = { lodge_id: string; lodge: string; active: boolean; last_seen_at: Date | null; online: boolean | null; active_sessions: number | null;
  users: number; routeros_version: string | null; board: string | null; has_token: boolean; queued: number; failed: number; join_slug: string | null };

/**
 * One tile per lodge router: is it online, how many people are on it now. Click to open that router.
 * Routers send a full report every 30 minutes, so opening the page asks them all for a fresh one and shows
 * "Checking…" until it lands. Offline only shows when a router has not answered within 90 seconds.
 */
export async function LodgeTiles({ detail = false, login = false }: { detail?: boolean; login?: boolean }) {
  const rows = await q<Row>(
    `select l.id lodge_id, l.name lodge, l.active, r.last_seen_at, r.last_seen_at > now() - interval '5 minutes' online, r.active_sessions,
            (select count(*)::int from router_users u where u.router_id = r.id) users, r.routeros_version, r.board,
            r.agent_token_hash is not null has_token, ${JOIN_SLUG_SQL} join_slug,
            (select count(*)::int from router_commands c where c.router_id = r.id and c.status in ('queued', 'sent')) queued,
            (select count(*)::int from router_commands c where c.router_id = r.id and c.status = 'failed' and c.done_at > now() - interval '1 day') failed
       from lodges l left join routers r on r.lodge_id = l.id
      where l.active or r.id is not null
      order by (r.agent_token_hash is not null) desc, l.active desc, l.name`).catch(() => [] as Row[]);
  const waiting = rows.filter((r) => r.has_token && !r.online).length;
  return (
    <StatusCheck waiting={waiting}>
    <div className="tiles-bar"><RefreshButton /></div>
    <div className="lodge-tiles">
      {rows.map((r) => {
        const fresh = !!r.online;
        const loginUrl = r.has_token ? routerLoginUrl(r.lodge, r.join_slug) : null;
        return (
          <div key={r.lodge_id} className="lodge-tile">
            <div className="lodge-tile-top">
              <RouterStatus connected={r.has_token} fresh={fresh} as="dot" />
              <Link href={`/admin/routers/${r.lodge_id}`} className="lodge-tile-link">{r.lodge}</Link>
              <RouterStatus connected={r.has_token} fresh={fresh} />
            </div>
            {r.has_token && fresh
              ? <div className="lodge-tile-big">{r.active_sessions ?? 0}<small>online now</small></div>
              : <div className="lodge-tile-big" style={{ color: 'var(--muted)', fontSize: '1rem', padding: '7px 0 4px' }}>{!r.has_token ? 'Not on panel yet' : <NotReporting />}</div>}
            <div className="muted">
              {r.has_token ? `Last report ${ago(r.last_seen_at)}` : 'Codes not on sale'}
              {r.failed ? <> · <span style={{ color: 'var(--bad)' }}>{r.failed} failed today</span></> : null}
            </div>
            {detail && r.has_token && (
              <div className="muted">
                {r.users || 0} codes on router{r.queued ? ` · ${r.queued} waiting` : ''}
                {r.routeros_version ? ` · ${[r.board, `v${r.routeros_version}`].filter(Boolean).join(' ')}` : ''}
                {!r.active ? ' · lodge off' : ''}
              </div>
            )}
            {login && loginUrl && <a href={loginUrl} target="_blank" rel="noopener noreferrer" className="tile-login">Router login ↗</a>}
          </div>
        );
      })}
    </div>
    </StatusCheck>
  );
}
