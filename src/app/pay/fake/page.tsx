import { notFound } from 'next/navigation';
import { currentCustomer } from '@/lib/auth';
import { naira } from '@/lib/format';
import { orderByReference } from '@/lib/orders';
import { payVia } from '@/lib/paystack';
import { testMode } from '@/lib/mode';
import { fakePay } from '../../actions';

export default async function FakePay({ searchParams }: { searchParams: Promise<{ reference?: string }> }) {
  const { reference = '' } = await searchParams;
  const customer = await currentCustomer();
  const order = await orderByReference(reference);
  if (!order || (customer ? order.customer_id !== customer.id : Date.now() - new Date(order.created_at).getTime() > 3600_000)) notFound();
  if (payVia(order.is_test) !== 'fake' || (order.is_test && !(await testMode()))) notFound();
  return (
    <div className="card narrow">
      <h1>Pretend payment</h1>
      <p>This stands in for Paystack while the site is in test mode.</p>
      <p><strong>{order.plan_name}</strong> at {order.lodge_name}<br /><span className="price">{naira(order.amount_kobo)}</span>
        {order.fee_kobo > 0 && <><br /><span className="muted">{naira(order.amount_kobo - order.fee_kobo)} plan + {naira(order.fee_kobo)} service fee</span></>}</p>
      <form action={fakePay} className="row">
        <input type="hidden" name="reference" value={reference} />
        <button name="result" value="paid">Pay (pretend)</button>
        <button name="result" value="cancel" className="alt">Cancel</button>
      </form>
    </div>
  );
}
