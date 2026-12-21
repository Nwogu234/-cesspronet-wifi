import { q } from '@/lib/db';
import { deletePlan, savePlan } from '../../actions';

type Plan = { id: string; lodge_id: string; lodge_name: string; name: string; price_kobo: number; duration_label: string; duration_minutes: number | null;
  data_label: string | null; speed_label: string | null; devices: number; router_profile_name: string; device_profile_name: string | null;
  low_stock_threshold: number; active: boolean; orders?: string };

function Fields({ p }: { p?: Plan }) {
  return (
    <>
      <div className="row">
        <div><label>Plan name (as in uploads)</label><input name="name" required defaultValue={p?.name} placeholder="2days 4gb" /></div>
        <div><label>Price (naira)</label><input name="price" type="number" min="1" step="1" required defaultValue={p ? p.price_kobo / 100 : ''} /></div>
        <div><label>Duration shown</label><input name="duration_label" required defaultValue={p?.duration_label} placeholder="2 days" /></div>
        <div><label>Data shown</label><input name="data_label" defaultValue={p?.data_label ?? ''} placeholder="4 GB" /></div>
      </div>
      <div className="row">
        <div><label>Speed shown</label><input name="speed_label" defaultValue={p?.speed_label ?? ''} placeholder="5 Mbps" /></div>
        <div><label>Devices</label><input name="devices" type="number" min="1" max="10" defaultValue={p?.devices ?? 1} /></div>
        <div><label>Router profile</label><input name="router_profile_name" defaultValue={p?.router_profile_name} placeholder="same as plan name" /></div>
        <div><label>Device profile</label><input name="device_profile_name" defaultValue={p?.device_profile_name ?? ''} placeholder="1device" /></div>
        <div><label>Warn when stock is at</label><input name="low_stock_threshold" type="number" min="0" defaultValue={p?.low_stock_threshold ?? 20} /></div>
      </div>
      <p><label className="check"><input type="checkbox" name="active" defaultChecked={p?.active ?? true} />On sale</label></p>
    </>
  );
}

export default async function Plans({ searchParams }: { searchParams: Promise<{ e?: string; saved?: string }> }) {
  const sp = await searchParams;
  const lodges = await q<{ id: string; name: string; slug: string; router_identity: string | null }>('select id, name, slug, router_identity from lodges order by name');
  const plans = await q<Plan>('select p.*, l.name lodge_name, (select count(*) from orders o where o.plan_id = p.id) orders from plans p join lodges l on l.id = p.lodge_id order by l.name, p.sort_order, p.price_kobo');
  return (
    <>
      <h1>Plans</h1>
      {sp.e && <div className="note bad">{sp.e}</div>}
      {sp.saved && <div className="note ok">Saved.</div>}
      <p className="muted">Each lodge has its own plans and prices. The plan name must match the plan name used when uploading codes.</p>
      {lodges.map((l) => (
        <div key={l.id}>
          <h2>{l.name} <span className="muted">/l/{l.slug}{l.router_identity ? ` · router "${l.router_identity}"` : ''}</span></h2>
          {plans.filter((p) => p.lodge_id === l.id).map((p) => (
            <details className="card" key={p.id}>
              <summary><strong>{p.name}</strong> · ₦{(p.price_kobo / 100).toLocaleString()} · {p.duration_label} {!p.active && <span className="tag">off</span>}</summary>
              <form action={savePlan}><input type="hidden" name="id" value={p.id} /><Fields p={p} /><button>Save</button></form>
              <form action={deletePlan} style={{ marginTop: 12 }}>
                <input type="hidden" name="id" value={p.id} />
                <button className="danger sm" disabled={Number(p.orders) > 0}>Delete plan and its unsold codes</button>
                {Number(p.orders) > 0 && <span className="muted"> Has sales, so it can only be taken off sale.</span>}
              </form>
            </details>
          ))}
          <details className="card">
            <summary>Add a plan at {l.name}</summary>
            <form action={savePlan}><input type="hidden" name="lodge_id" value={l.id} /><Fields /><button>Add plan</button></form>
          </details>
        </div>
      ))}
      {lodges.length === 0 && <div className="note warn">Add a lodge first, under Lodges.</div>}
    </>
  );
}
