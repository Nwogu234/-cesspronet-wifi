import { q } from '@/lib/db';
import { naira } from '@/lib/format';
import { testMode } from '@/lib/mode';

type PlanRow = { id: string; name: string; price_kobo: number; duration_label: string; data_label: string | null; speed_label: string | null; devices: number; available: string };

/** A lodge's plans with Buy buttons (Buy opens checkout, which shows the fee). Used by the lodge page and My WiFi. */
export async function LodgePlans({ lodgeId, onPanel }: { lodgeId: string; onPanel: boolean }) {
  const test = await testMode();
  const plans = await q<PlanRow>(
    `select p.id, p.name, p.price_kobo, p.duration_label, p.data_label, p.speed_label, p.devices, s.available
       from plans p join ${test ? 'plan_stock_test' : 'plan_stock'} s on s.plan_id = p.id
      where p.lodge_id = $1 and p.active and p.voucher_days is null order by p.sort_order, p.price_kobo`, [lodgeId]);
  return (
    <>
      {plans.length === 0 && <div className="note warn">No plans are on sale here yet.</div>}
      {plans.length > 0 && !onPanel && <div className="note warn">This lodge is not connected yet. Codes go on sale soon.</div>}
      <div className="plan-list" id="plans">
        {plans.map((p) => {
          // Sold out until the lodge's router is on the panel (checkout refuses too).
          const inStock = onPanel && Number(p.available) > 0;
          return (
            <form action="/pay/confirm" method="get" className={`plan-row${inStock ? '' : ' off'}`} key={p.id}>
              <input type="hidden" name="plan" value={p.id} />
              <div className="plan-row-main">
                <div className="plan-row-name">{p.name}</div>
                <div className="plan-row-specs">
                  {[p.duration_label, p.data_label ?? 'Unlimited data', p.speed_label, `${p.devices} device${p.devices > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="plan-row-buy">
                <div className="plan-row-price">{naira(p.price_kobo)}</div>
                <button disabled={!inStock} aria-label={inStock ? `Buy ${p.name} for ${naira(p.price_kobo)}` : `${p.name} is sold out`}>{inStock ? 'Buy' : 'Sold out'}</button>
              </div>
            </form>
          );
        })}
      </div>
    </>
  );
}
