import { q } from '@/lib/db';
import { currentAdmin, requireAdmin } from '@/lib/auth';
import { deleteLodge, saveLodge, updateLodge } from '../../actions';

type Lodge = { id: string; name: string; slug: string; router_identity: string | null; hotspot_login_url: string | null; active: boolean; plans: string; codes: string; orders: string };

export default async function Lodges({ searchParams }: { searchParams: Promise<{ e?: string; saved?: string }> }) {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const sp = await searchParams;
  const admin = await currentAdmin();
  const owner = admin?.role === 'owner';
  const lodges = await q<Lodge>(
    `select l.*, (select count(*) from plans p where p.lodge_id = l.id) plans,
            (select count(*) from codes c where c.lodge_id = l.id and c.state = 'unused' and not c.is_test) codes,
            (select count(*) from orders o where o.lodge_id = l.id) orders
       from lodges l order by l.active desc, l.name`);
  return (
    <>
      <h1>Lodges and routers</h1>
      <p className="muted">One lodge is one router. Each has its own plans, prices and codes.</p>
      {sp.e && <div className="note bad">{sp.e}</div>}
      {sp.saved && <div className="note ok">Saved.</div>}
      {!owner && <div className="note">Only a Lord admin can add, change or remove lodges.</div>}
      {lodges.map((l) => (
        <details className="card" key={l.id}>
          <summary>
            <strong>{l.name}</strong> {l.active ? <span className="tag ok">On</span> : <span className="tag">Off</span>}
            <span className="muted"> · {l.plans} plans · {l.codes} unused codes · {l.orders} orders</span>
          </summary>
          <form action={updateLodge}>
            <input type="hidden" name="id" value={l.id} />
            <div className="row">
              <div><label>Lodge name</label><input name="name" required defaultValue={l.name} disabled={!owner} /></div>
              <div><label>Router name (identity)</label><input name="router_identity" defaultValue={l.router_identity ?? ''} disabled={!owner} /></div>
              <div><label>Router login page address</label><input name="hotspot_login_url" defaultValue={l.hotspot_login_url ?? ''} placeholder="http://192.168.88.1/login (used if left empty)" disabled={!owner} /></div>
            </div>
            <p><label className="check"><input type="checkbox" name="active" defaultChecked={l.active} disabled={!owner} />On (shown on the site and selling)</label></p>
            <p className="muted">Site link for this lodge: <code>/l/{l.slug}</code></p>
            {owner && <button>Save</button>}
          </form>
          {owner && (
            <form action={deleteLodge} style={{ marginTop: 12 }}>
              <input type="hidden" name="id" value={l.id} />
              <button className="danger sm" disabled={Number(l.orders) > 0}>Delete lodge, its plans and unsold codes</button>
              {Number(l.orders) > 0 && <span className="muted"> Has sales, so it can only be switched off.</span>}
            </form>
          )}
        </details>
      ))}
      {lodges.length === 0 && <div className="note warn">No lodges yet.</div>}
      {owner && (
        <>
          <h2>Add a lodge</h2>
          <form action={saveLodge} className="card">
            <div className="row">
              <div><label>Lodge name</label><input name="name" required placeholder="OKC Lodge" /></div>
              <div><label>Router name (identity)</label><input name="router_identity" placeholder="PINK LODGE ROUTER" /></div>
              <div><label>Router login page address</label><input name="hotspot_login_url" placeholder="http://192.168.88.1/login (used if left empty)" /></div>
            </div>
            <p><button>Add lodge</button></p>
          </form>
        </>
      )}
    </>
  );
}
