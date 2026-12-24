import { requireAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { when } from '@/lib/format';
import { emailConfigured } from '@/lib/email';
import { NOTICE_KINDS, REMINDER_STAGES, pushConfigured, settingOn } from '@/lib/push';
import { createNotice, deleteNotice, endNotice, setReminders } from '../../notices-actions';

type Notice = {
  id: string; kind: string; title: string; body: string; link_url: string | null; show_on_site: boolean; starts_at: Date; ends_at: Date | null;
  push_at: Date | null; push_sent_at: Date | null; push_sent: number; push_failed: number; send_push: boolean; send_email: boolean; email_sent: number; email_failed: number; ended_at: Date | null; lodge_name: string | null; created_by_name: string | null;
};

const KIND_LABEL = Object.fromEntries(NOTICE_KINDS.map((k) => [k.value, k.label]));
const KIND_TAG: Record<string, string> = { maintenance: 'warn', outage: 'bad', promo: 'ok', info: '' };

/** Now in Nigeria time, formatted for a datetime-local input. */
function lagosNow(addMinutes = 0): string {
  const d = new Date(Date.now() + 3600_000 + addMinutes * 60_000);
  return d.toISOString().slice(0, 16);
}

function status(n: Notice): { text: string; tag: string } {
  const now = Date.now();
  if (n.ended_at) return { text: 'Ended', tag: '' };
  if (n.ends_at && new Date(n.ends_at).getTime() <= now) return { text: 'Finished', tag: '' };
  if (n.show_on_site && new Date(n.starts_at).getTime() <= now) return { text: 'Showing now', tag: 'ok' };
  if (n.show_on_site) return { text: 'Starts later', tag: 'warn' };
  return { text: n.push_sent_at ? 'Sent' : 'Waiting to send', tag: n.push_sent_at ? '' : 'warn' };
}

export default async function Notices({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const sp = await searchParams;
  const lodges = await q<{ id: string; name: string }>('select id, name from lodges where active order by name');
  const notices = await q<Notice>(
    `select n.*, l.name lodge_name, a.full_name created_by_name from notices n
       left join lodges l on l.id = n.lodge_id left join admins a on a.id = n.created_by
      order by (n.ended_at is null and (n.ends_at is null or n.ends_at > now())) desc, n.created_at desc limit 100`);
  const subs = (await q<{ total: string; promos: string; customers: string }>(
    `select count(*) total, count(*) filter (where wants_promos) promos, count(distinct customer_id) customers from push_subscriptions`))[0];
  const reminders = await q<{ stage: string; n: string; sent: string; emailed: string }>(
    `select stage, count(*) n, coalesce(sum(sent), 0) sent, coalesce(sum(emailed), 0) emailed from plan_reminders where sent_at > now() - interval '30 days' group by stage`);
  const remindersBy = Object.fromEntries(reminders.map((r) => [r.stage, r]));
  const planOn = await settingOn('plan_reminders');
  const againOn = await settingOn('comeback_reminders');
  const configured = pushConfigured();
  const mailOn = emailConfigured();
  const emailers = (await q<{ n: string; promos: string }>(
    `select count(*) filter (where email_alerts) n, count(*) filter (where email_alerts and email_promos) promos from customers where email is not null and email_verified_at is not null`))[0];
  const cronSet = Boolean(process.env.CRON_SECRET);
  const live = notices.filter((n) => !n.ended_at && !(n.ends_at && new Date(n.ends_at).getTime() <= Date.now()));
  const past = notices.filter((n) => !live.includes(n));

  return (
    <>
      <h1>Notices and alerts</h1>
      <p className="muted">Tell customers about maintenance, outages and offers. A notice can show as a banner on the WiFi pages, go to their phones as a notification, or both.</p>
      {sp.e && <div className="note bad">{sp.e}</div>}
      {sp.ok && <div className="note ok">{sp.ok}</div>}
      {!configured && <div className="note warn">Phone notifications are not switched on yet. Banners on the site work now. To send notifications, add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Vercel (see the team guide).</div>}
      {!mailOn && <div className="note warn">Emails are not switched on yet. Add RESEND_API_KEY and EMAIL_FROM in Vercel (see the team guide).</div>}
      {(configured || mailOn) && !cronSet && <div className="note warn">Scheduled notifications and plan reminders need CRON_SECRET set in Vercel. &quot;Send now&quot; works without it.</div>}

      <div className="grid">
        <div className="card stat"><div className="muted">Phones with alerts on</div><div className="price">{Number(subs.total)}</div><div className="muted">{Number(subs.customers)} customer accounts · {Number(subs.promos)} accept offers</div></div>
        <div className="card stat"><div className="muted">Customers with a confirmed email</div><div className="price">{Number(emailers.n)}</div><div className="muted">{Number(emailers.promos)} accept offers</div></div>
        <div className="card stat"><div className="muted">Showing on the site now</div><div className="price">{live.filter((n) => n.show_on_site && new Date(n.starts_at).getTime() <= Date.now()).length}</div><div className="muted">notices</div></div>
      </div>

      <h2 id="new">New notice</h2>
      <form action={createNotice} className="card">
        <div className="row">
          <div><label>What is it?</label>
            <select name="kind" defaultValue="maintenance">{NOTICE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></div>
          <div><label>Which lodge?</label>
            <select name="lodge" defaultValue="all"><option value="all">All lodges</option>{lodges.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
        </div>
        <p><label>Title (short, up to 80 letters)</label><input name="title" required maxLength={80} placeholder="WiFi maintenance on Saturday" /></p>
        <p><label>Message</label><textarea className="plain" name="body" maxLength={600} placeholder="The WiFi will be off from 10 AM to 12 noon on Saturday while we upgrade the equipment." /></p>
        <p><label>Link (optional, a page on this site)</label><input name="link" placeholder="/wifi" /></p>
        <fieldset className="card" style={{ margin: '14px 0', boxShadow: 'inset 0 0 0 1px var(--line)' }}>
          <label className="check"><input type="checkbox" name="show_on_site" defaultChecked />Show as a banner on the WiFi site</label>
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>From (Nigeria time)</label><input type="datetime-local" name="starts_at" defaultValue={lagosNow()} /></div>
            <div><label>Until (empty = until you end it)</label><input type="datetime-local" name="ends_at" /></div>
          </div>
        </fieldset>
        <fieldset className="card" style={{ margin: '14px 0', boxShadow: 'inset 0 0 0 1px var(--line)' }}>
          <div className="checks">
            <label className="check"><input type="radio" name="push" value="none" defaultChecked style={{ width: 18, height: 18, margin: '0 10px 0 0', verticalAlign: -3 }} />Don&apos;t send a message</label>
            <label className="check"><input type="radio" name="push" value="now" style={{ width: 18, height: 18, margin: '0 10px 0 0', verticalAlign: -3 }} />Send now</label>
            <label className="check"><input type="radio" name="push" value="later" style={{ width: 18, height: 18, margin: '0 10px 0 0', verticalAlign: -3 }} />Send at</label>
          </div>
          <div className="checks" style={{ marginTop: 10 }}>
            <label className="check"><input type="checkbox" name="send_push" defaultChecked />To phones with alerts on</label>
            <label className="check"><input type="checkbox" name="send_email" defaultChecked />By email</label>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>Send time (Nigeria time, if &quot;Send at&quot;)</label><input type="datetime-local" name="push_at" defaultValue={lagosNow(60)} /></div>
          </div>
          <p className="muted" style={{ marginBottom: 0 }}>A lodge notice goes to phones that turned alerts on at that lodge or bought a plan there in the last 90 days. Emails go to customers who bought there (or anywhere, for all lodges) in the last 120 days. Offers go only to people who accepted offers. Every email has an unsubscribe link.</p>
        </fieldset>
        <button>Save notice</button>
      </form>

      <h2 id="current">Current and upcoming</h2>
      {live.length === 0 && <div className="note">Nothing showing or scheduled.</div>}
      {live.map((n) => <NoticeCard key={n.id} n={n} />)}

      <h2 id="reminders">Plan reminders</h2>
      <form action={setReminders} className="card">
        <p className="muted" style={{ marginTop: 0 }}>Sent by themselves to customers who turned alerts on, and by email to customers who gave an email address. A plan&apos;s time counts from when it was bought, until the routers report real usage. Buying a new plan at the same lodge stops the reminders for the old one.</p>
        <label className="check"><input type="checkbox" name="plan_reminders" defaultChecked={planOn} />Plan ending soon, and plan has ended</label><br />
        <label className="check"><input type="checkbox" name="comeback_reminders" defaultChecked={againOn} />Buy-again reminders 2 days, 1 week and 2 weeks after a plan ends (only to people who accepted offers)</label>
        <table style={{ marginTop: 14 }}><thead><tr><th>Reminder</th><th>Last 30 days</th></tr></thead><tbody>
          {REMINDER_STAGES.map((s) => <tr key={s.stage}><td>{s.label}</td><td>{Number(remindersBy[s.stage]?.sent ?? 0)} to phones · {Number(remindersBy[s.stage]?.emailed ?? 0)} emails</td></tr>)}
        </tbody></table>
        <p style={{ marginBottom: 0 }}><button className="sm">Save reminder settings</button></p>
      </form>

      {past.length > 0 && <h2>Past notices</h2>}
      {past.map((n) => <NoticeCard key={n.id} n={n} />)}
    </>
  );
}

function NoticeCard({ n }: { n: Notice }) {
  const s = status(n);
  return (
    <details className="card">
      <summary>
        <span className={`tag ${KIND_TAG[n.kind] ?? ''}`}>{KIND_LABEL[n.kind] ?? n.kind}</span> <strong>{n.title}</strong>
        <span className="muted"> · {n.lodge_name ?? 'All lodges'} · </span><span className={`tag ${s.tag}`}>{s.text}</span>
      </summary>
      {n.body && <p className="lead-msg">{n.body}</p>}
      <table><tbody>
        <tr><th>Banner</th><td>{n.show_on_site ? `${when(n.starts_at)} to ${n.ends_at ? when(n.ends_at) : 'when ended'}` : 'Not shown on the site'}</td></tr>
        <tr><th>Message</th><td>{!n.push_at ? 'None' : n.push_sent_at
          ? `Sent ${when(n.push_sent_at)}: ${[n.send_push && `${n.push_sent} phone${n.push_sent === 1 ? '' : 's'}${n.push_failed ? ` (${n.push_failed} failed)` : ''}`, n.send_email && `${n.email_sent} email${n.email_sent === 1 ? '' : 's'}${n.email_failed ? ` (${n.email_failed} failed)` : ''}`].filter(Boolean).join(', ')}`
          : `Will send ${when(n.push_at)} ${[n.send_push && 'to phones', n.send_email && 'by email'].filter(Boolean).join(' and ')}`}</td></tr>
        {n.link_url && <tr><th>Link</th><td>{n.link_url}</td></tr>}
        <tr><th>Added</th><td>{n.created_by_name ?? ''}</td></tr>
      </tbody></table>
      <div className="row" style={{ marginTop: 12 }}>
        {!n.ended_at && <form action={endNotice}><input type="hidden" name="id" value={n.id} /><button className="alt sm">End now</button></form>}
        <form action={deleteNotice}><input type="hidden" name="id" value={n.id} /><button className="danger sm">Delete</button></form>
      </div>
    </details>
  );
}
