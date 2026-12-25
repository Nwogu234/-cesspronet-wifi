import { requireOwner, roleLabel } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { normalisePhone, when } from '@/lib/format';
import { siteUrl } from '@/lib/paystack';
import { changeAdmin, grantAdmin, resetTwoStep, teamResetLink } from '../../team-actions';

type Member = { id: string; name: string; email: string; role: string; active: boolean; linked: boolean; totp: boolean;
  granted_at: Date | null; granted_by: string | null };
type Found = { id: string; full_name: string; email: string | null; phone: string | null; admin_role: string | null; admin_active: boolean | null };

export default async function Team({ searchParams }: { searchParams: Promise<{ e?: string; saved?: string; find?: string; link?: string; for?: string }> }) {
  const me = await requireOwner(); // auth: Lord admin only, checked in the page itself
  const sp = await searchParams;
  const members = await q<Member>(
    `select a.id, coalesce(c.full_name, a.full_name) name, coalesce(c.email, a.email) email, a.role, a.active,
            a.customer_id is not null linked, a.totp_enabled_at is not null totp, a.granted_at, coalesce(gc.full_name, g.full_name) granted_by
       from admins a
       left join customers c on c.id = a.customer_id
       left join admins g on g.id = a.granted_by
       left join customers gc on gc.id = g.customer_id
      where a.role <> 'agent'
      order by a.active desc, a.role = 'owner' desc, a.created_at`);
  const find = (sp.find ?? '').trim().slice(0, 200);
  const phone = find && !find.includes('@') ? normalisePhone(find) : null;
  // Exact email or phone only, so this is not a way to browse customers.
  const found = find ? await one<Found>(
    `select c.id, c.full_name, c.email, c.phone, a.role admin_role, a.active admin_active
       from customers c left join admins a on a.customer_id = c.id
      where (position('@' in $1) > 0 and lower(c.email) = lower($1)) or ($2::text is not null and c.phone = $2)`, [find, phone]) : null;
  return (
    <>
      <h1>Team</h1>
      <p className="muted">
        Who can log in to admin. A <strong>Lord admin</strong> can do everything, including the router controls and this page.
        An <strong>Admin</strong> can do everything except manage the team, add or remove lodges and mark refunds.
        Only a Lord admin sees this page. People with admin access cannot reset a forgotten password by email:
        a Lord admin makes them a reset link here instead.
      </p>
      {sp.e && <div className="note bad">{sp.e}</div>}
      {sp.saved && <div className="note ok">{sp.saved}</div>}
      {sp.link && sp.link.startsWith(siteUrl() + '/reset-password?t=') && (
        <div className="note ok">
          Password reset link for {sp.for}. Send it to them privately (for example WhatsApp). It works once, for 1 hour:
          <div style={{ wordBreak: 'break-all', marginTop: 6 }}><code>{sp.link}</code></div>
        </div>
      )}

      {members.map((m) => (
        <div className="card" key={m.id}>
          <strong>{m.name}</strong> <span className={`tag ${m.role === 'owner' ? 'ok' : ''}`}>{roleLabel(m.role)}</span>
          {!m.active && <> <span className="tag warn">switched off</span></>}
          {m.totp ? <> <span className="tag ok">two-step on</span></> : m.role === 'owner' ? <> <span className="tag warn">no two-step yet</span></> : null}
          {m.id === me.id && <span className="muted"> · you</span>}
          <div className="muted">
            {m.email} · {m.linked ? 'logs in with their WiFi account' : 'separate admin login'}
            {m.granted_at && <><br />Given access {when(m.granted_at)}{m.granted_by ? ` by ${m.granted_by}` : ''}</>}
          </div>
          {m.id !== me.id && (
            <div className="row" style={{ marginTop: 8, gap: 8 }}>
              {m.active && (
                <form action={changeAdmin} style={{ flex: '0 0 auto' }}>
                  <input type="hidden" name="id" value={m.id} />
                  <input type="hidden" name="role" value={m.role === 'owner' ? 'admin' : 'owner'} />
                  <button className="sm alt">{m.role === 'owner' ? 'Make Admin' : 'Make Lord admin'}</button>
                </form>
              )}
              {m.linked && m.active && (
                <form action={teamResetLink} style={{ flex: '0 0 auto' }}>
                  <input type="hidden" name="id" value={m.id} />
                  <button className="sm alt">Password reset link</button>
                </form>
              )}
              {m.totp && (
                <form action={resetTwoStep} style={{ flex: '0 0 auto' }}>
                  <input type="hidden" name="id" value={m.id} />
                  <button className="sm alt">Reset two-step login</button>
                </form>
              )}
              <form action={changeAdmin} style={{ flex: '0 0 auto' }}>
                <input type="hidden" name="id" value={m.id} />
                <input type="hidden" name="active" value={m.active ? 'off' : 'on'} />
                <button className="sm alt">{m.active ? 'Switch off access' : 'Switch access back on'}</button>
              </form>
            </div>
          )}
        </div>
      ))}

      <h2 id="add">Give someone admin access</h2>
      <p className="muted">
        They first make a normal account on this site. Type the email or phone number of that account.
        After you give access they log in at /admin with the same details. Their password must be at least 10 characters.
      </p>
      <form className="row card" style={{ alignItems: 'end' }} action="/admin/team#add">
        <div><label>Their account email or phone</label><input name="find" defaultValue={find} required placeholder="name@example.com" /></div>
        <div style={{ flex: '0 0 auto' }}><button>Find account</button></div>
      </form>
      {find && !found && <div className="note">No account with exactly that email or phone number.</div>}
      {found && (
        <div className="card">
          <strong>{found.full_name}</strong>
          <div className="muted">{found.email ?? 'No email'}{found.phone ? ` · phone ending ${found.phone.slice(-4)}` : ''}</div>
          {found.admin_role
            ? <div className="note">{found.admin_active ? `Already ${roleLabel(found.admin_role)}.` : 'Had access before; switch it back on above.'}</div>
            : (
              <form action={grantAdmin} className="row" style={{ marginTop: 8, alignItems: 'end' }}>
                <input type="hidden" name="customer_id" value={found.id} />
                <div>
                  <label>Role</label>
                  <select name="role" defaultValue="admin">
                    <option value="admin">Admin</option>
                    <option value="owner">Lord admin</option>
                  </select>
                </div>
                <div style={{ flex: '0 0 auto' }}><button>Give access</button></div>
              </form>
            )}
        </div>
      )}
    </>
  );
}
