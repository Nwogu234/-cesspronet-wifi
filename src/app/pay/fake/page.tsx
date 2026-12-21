import { notFound } from 'next/navigation';
import { requireCustomer } from '@/lib/auth';
import { naira } from '@/lib/format';
import { orderByReference } from '@/lib/orders';
import { paymentMode } from '@/lib/paystack';
import { fakePay } from '../../actions';

export default async function FakePay({ searchParams }: { searchParams: Promise<{ reference?: string }> }) {
  if (paymentMode() !== 'fake') notFound();
  const { reference = '' } = await searchParams;
  const customer = await requireCustomer('/wifi');
  const order = await orderByReference(reference);
  if (!order || order.customer_id !== customer.id) notFound();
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
