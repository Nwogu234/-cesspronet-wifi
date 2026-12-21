import Link from 'next/link';
import { q } from '@/lib/db';

type Notice = { id: string; kind: string; title: string; body: string; link_url: string | null; ends_at: Date | null; lodge_name: string | null };

const LABEL: Record<string, string> = { maintenance: 'Maintenance', outage: 'Service alert', promo: 'Offer', info: 'News' };

function until(d: Date | null): string {
  if (!d) return '';
  return 'Until ' + new Date(d).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

/**
 * Banners for live notices. lodgeIds: the lodges this page is about. 'all' shows every lodge's notices
 * (labelled with the lodge name), an empty list shows only notices for every lodge.
 */
export async function Notices({ lodgeIds }: { lodgeIds: string[] | 'all' }) {
  const rows = await q<Notice>(
    `select n.id, n.kind, n.title, n.body, n.link_url, n.ends_at, l.name lodge_name
       from notices n left join lodges l on l.id = n.lodge_id
      where n.show_on_site and n.ended_at is null and n.starts_at <= now() and (n.ends_at is null or n.ends_at > now())
        and (n.lodge_id is null or $1::boolean or n.lodge_id = any($2::uuid[]))
      order by case n.kind when 'outage' then 0 when 'maintenance' then 1 when 'promo' then 2 else 3 end, n.starts_at desc
      limit 5`, [lodgeIds === 'all', lodgeIds === 'all' ? [] : lodgeIds]).catch(() => []);
  if (!rows.length) return null;
  return (
    <div className="notices">
      {rows.map((n) => (
        <div key={n.id} className={`notice-banner ${n.kind}`} role={n.kind === 'outage' ? 'alert' : 'status'}>
          <div className="nb-kind">{LABEL[n.kind] ?? 'Notice'}{lodgeIds === 'all' && n.lodge_name ? ` · ${n.lodge_name}` : ''}</div>
          <strong>{n.title}</strong>
          {n.body && <p>{n.body}</p>}
          <div className="nb-foot">
            {n.ends_at && <span>{until(n.ends_at)}</span>}
            {n.link_url && <Link href={n.link_url}>{n.kind === 'promo' ? 'See the offer' : 'Find out more'} ›</Link>}
          </div>
        </div>
      ))}
    </div>
  );
}
