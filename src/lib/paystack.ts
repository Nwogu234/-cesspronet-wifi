import 'server-only';
import crypto from 'node:crypto';

const API = 'https://api.paystack.co';

export function paymentMode(): 'paystack' | 'fake' {
  return process.env.PAYMENT_MODE === 'paystack' ? 'paystack' : 'fake';
}

function key(): string {
  const k = process.env.PAYSTACK_SECRET_KEY;
  if (!k) throw new Error('PAYSTACK_SECRET_KEY is not set');
  return k;
}

export function siteUrl(): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return (process.env.SITE_URL || (vercel ? `https://${vercel}` : 'http://localhost:3000')).replace(/\/$/, '');
}

/** Returns the checkout page to send the buyer to. */
export async function startPayment(o: { reference: string; amountKobo: number; email: string; metadata: Record<string, string> }): Promise<string> {
  if (paymentMode() === 'fake') return `${siteUrl()}/pay/fake?reference=${encodeURIComponent(o.reference)}`;
  const res = await fetch(`${API}/transaction/initialize`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: o.email,
      amount: o.amountKobo,
      currency: 'NGN',
      reference: o.reference,
      callback_url: `${siteUrl()}/pay/callback`,
      metadata: o.metadata,
    }),
    cache: 'no-store',
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.status || !body.data?.authorization_url) {
    throw new Error(`Paystack initialize failed: ${body?.message ?? res.status}`);
  }
  return body.data.authorization_url as string;
}

export type Verified = { paid: boolean; amountKobo: number; currency: string; raw: unknown };

/** Ask Paystack directly whether this reference was paid. The only source of truth for releasing a code. */
export async function verifyPayment(reference: string): Promise<Verified> {
  if (paymentMode() === 'fake') throw new Error('verifyPayment is not used in fake mode');
  const res = await fetch(`${API}/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${key()}` },
    cache: 'no-store',
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.status) return { paid: false, amountKobo: 0, currency: '', raw: body };
  const d = body.data ?? {};
  return {
    paid: d.status === 'success' && d.currency === 'NGN' && d.reference === reference,
    amountKobo: Number(d.amount) || 0,
    currency: String(d.currency ?? ''),
    raw: { id: d.id, status: d.status, amount: d.amount, currency: d.currency, channel: d.channel, paid_at: d.paid_at, gateway_response: d.gateway_response },
  };
}

export function validWebhookSignature(rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = crypto.createHmac('sha512', key()).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
