import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { when } from '@/lib/format';
import { emailConfigured } from '@/lib/notify';
import { DAILY_CAP } from '@/lib/alerts';

type Row = { id: string; kind: string; title: string; body: string; link: string | null; urgent: boolean; audience: string;
  email_status: string; emailed_at: Date | null; created_at: Date; lodge: string | null };

const STATUS: Record<string, { text: string; tag: string }> = {
  sent: { text: 'Emailed', tag: 'ok' },
  summary: { text: 'In 7am summary', tag: 'ok' },
  waiting: { text: 'Waits for 7am', tag: '' },
  capped: { text: 'Daily limit hit', tag: 'warn' },
  none: { text: 'Not emailed', tag: 'warn' },
  failed: { text: 'Email failed', tag: 'bad' },
};

/** Everything the site raised for staff, newest first. Security alerts show only to people who get them. */
export default async function Alerts() {
  const me = await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const mine = await one<{ sec: boolean }>('select gets_security_alerts sec from admins where id = $1', [me.id]);
  const rows = await q<Row>(
    `select a.id, a.kind, a.title, a.body, a.link, a.urgent, a.audience, a.email_status, a.emailed_at, a.created_at, l.name lodge
       from alerts a left join lodges l on l.id = a.lodge_id
      where a.audience = 'team' or $1
      order by a.created_at desc limit 100`, [mine?.sec ?? false]);
  const who = await q<{ name: string }>(
    `select coalesce(c.full_name, a.full_name) name from admins a left join customers c on c.id = a.customer_id
      where a.active and a.role <> 'agent' and a.gets_alerts order by 1`);
  return (
    <>
      <h1>Staff alerts</h1>
      <p className="muted">
        The site checks routers, payments, codes and leads by itself.
        {' '}Emails go to: <strong>{who.length ? who.map((w) => w.name).join(', ') : 'nobody yet'}</strong>
        {me.role === 'owner' && <> (<Link href="/admin/team">change on Team</Link>)</>}.
        {' '}At night only urgent ones are emailed; the rest come at 7am. Up to {DAILY_CAP} a day.
      </p>
      {!emailConfigured() && <div className="note warn">Email is not set up on this site, so alerts are only listed here.</div>}
      {rows.length === 0 && <div className="note">No alerts yet.</div>}
      {rows.map((r) => {
        const st = STATUS[r.email_status] ?? { text: r.email_status, tag: '' };
        return (
          <div className="card" key={r.id}>
            <strong>{r.title}</strong>{' '}
            <span className={`tag ${st.tag}`}>{st.text}</span>
            {r.urgent && <> <span className="tag bad">urgent</span></>}
            {r.audience === 'security' && <> <span className="tag warn">security</span></>}
            <div className="muted">{when(r.created_at)}{r.lodge ? ` · ${r.lodge}` : ''}</div>
            <div style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{r.body}</div>
            {r.link && r.link.startsWith('/admin') && <div style={{ marginTop: 4 }}><Link href={r.link}>Open</Link></div>}
          </div>
        );
      })}
    </>
  );
}
