// auth: Paystack signature (validWebhookSignature); settle() then re-verifies the payment with Paystack.
import { NextResponse, type NextRequest } from 'next/server';
import { settle } from '@/lib/orders';
import { paymentMode, validWebhookSignature } from '@/lib/paystack';

export async function POST(req: NextRequest) {
  if (paymentMode() !== 'paystack') return NextResponse.json({ ok: false }, { status: 404 });
  const raw = await req.text();
  if (!validWebhookSignature(raw, { modern: req.headers.get('paystack-signature'), legacy: req.headers.get('x-paystack-signature') })) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let event: { event?: string; data?: { reference?: string } };
  try { event = JSON.parse(raw); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  if (event.event === 'charge.success' && typeof event.data?.reference === 'string') {
    try {
      // settle() re-verifies with Paystack and is safe to run more than once
      await settle(event.data.reference);
    } catch (e) {
      console.error('webhook settle failed', e);
      return NextResponse.json({ ok: false }, { status: 500 }); // Paystack will retry
    }
  }
  return NextResponse.json({ ok: true });
}
