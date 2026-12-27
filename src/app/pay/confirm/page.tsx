import Link from 'next/link';
import { notFound } from 'next/navigation';
import { one } from '@/lib/db';
import { currentCustomer } from '@/lib/auth';
import { naira, serviceFeeKobo } from '@/lib/format';
import { testMode } from '@/lib/mode';
import { LODGE_ON_PANEL } from '@/lib/on-panel';
import { voucherOffer, VOUCHER_USE_DAYS } from '@/lib/points';
import { buy } from '../../actions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checkout: shows the plan, the payment fee and the total before the buyer goes to Paystack. */
export default async function Confirm({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { plan: planId = '' } = await searchParams;
  if (!UUID.test(planId)) notFound();
  const test = await testMode();
  const p = await one<{ id: string; name: string; price_kobo: number; duration_label: string; data_label: string | null; speed_label: string | null;
    devices: number; available: string; lodge_id: string; lodge_name: string; lodge_slug: string; on_panel: boolean }>(
    `select p.id, p.name, p.price_kobo, p.duration_label, p.data_label, p.speed_label, p.devices, s.available,
            l.id lodge_id, l.name lodge_name, l.slug lodge_slug, ${LODGE_ON_PANEL} on_panel
       from plans p join lodges l on l.id = p.lodge_id join ${test ? 'plan_stock_test' : 'plan_stock'} s on s.plan_id = p.id
      where p.id = $1 and p.active and p.voucher_days is null and l.active`, [planId]);
  if (!p) notFound();
  const customer = await currentCustomer();
  // Same sum beginCheckout charges: plan price plus the payment fee.
  const fee = serviceFeeKobo();
  const total = p.price_kobo + fee;
  const inStock = p.on_panel && Number(p.available) > 0;
  // CessPoints free days: offered only to a signed-in buyer with the points, at their main lodge, while free-day codes are left.
  const offer = customer && inStock ? await voucherOffer(customer.id, p.lodge_id, test) : null;
  return (
    <>
      <section className="app-hello">
        <div>
          <p className="app-hello-sub">{p.lodge_name}</p>
          <h1>Checkout</h1>
        </div>
        <Link href={`/l/${p.lodge_slug}`} className="chip">Change plan</Link>
      </section>
      <div className="card checkout">
        <div className="plan-row-name">{p.name}</div>
        <div className="plan-row-specs">
          {[p.duration_label, p.data_label ?? 'Unlimited data', p.speed_label, `${p.devices} device${p.devices > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
        </div>
        <table className="sum"><tbody>
          <tr><th>Plan</th><td>{naira(p.price_kobo)}</td></tr>
          {fee > 0 && <tr><th>Payment fee</th><td>{naira(fee)}</td></tr>}
          <tr className="sum-total"><th>Total</th><td>{naira(total)}</td></tr>
        </tbody></table>
        {inStock ? (
          <form action={buy}>
            <input type="hidden" name="plan" value={p.id} />
            <input type="hidden" name="slug" value={p.lodge_slug} />
            {offer && (
              <fieldset className="free-day">
                <legend>Add free days with your CessPoints</legend>
                <div className="free-day-opts">
                  {Array.from({ length: offer.max_days + 1 }, (_, n) => (
                    <label className="check" key={n}><input type="radio" name="free_days" value={n} defaultChecked={n === 0} />{n === 0 ? 'None' : `${n} day${n > 1 ? 's' : ''}`}</label>
                  ))}
                </div>
                <small>{offer.points_cost.toLocaleString()} points a day. Unlimited, 1 device. Start within {VOUCHER_USE_DAYS} days.</small>
              </fieldset>
            )}
            <button className="wide">Pay {naira(total)}</button>
          </form>
        ) : <div className="note warn">{p.on_panel ? 'Sorry, this plan just sold out.' : 'This lodge is not connected yet. Codes go on sale soon.'}</div>}
        {!customer && inStock && <p className="muted center">New here? You make an account first.</p>}
      </div>
      <p className="pay-tip">Bank page not loading? Choose <b>Pay with Transfer</b> or <b>USSD</b>.</p>
    </>
  );
}
