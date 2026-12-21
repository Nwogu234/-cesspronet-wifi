import 'server-only';
import crypto from 'node:crypto';

const API = 'https://api.paystack.co';

export function paymentMode(): 'paystack' | 'fake' {
  return process.env.PAYMENT_MODE === 'paystack' ? 'paystack' : 'fake';
}

/** True when the configured key would move real money. */
export function liveKey(): boolean {
  return /^(sk|rk)_live_/.test(process.env.PAYSTACK_SECRET_KEY ?? '');
}

function key(): string {
  const k = process.env.PAYSTACK_SECRET_KEY;
  if (!k) throw new Error('PAYSTACK_SECRET_KEY is not set');
  // Safety: a live key is refused until PAYSTACK_ALLOW_LIVE=1 is set on purpose.
  if (liveKey() && process.env.PAYSTACK_ALLOW_LIVE !== '1')
    throw new Error('PAYSTACK_SECRET_KEY is a live key but PAYSTACK_ALLOW_LIVE is not 1');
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

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * Paystack signs webhooks in two ways. We accept either:
 *  - New: header "Paystack-Signature: t=<unix seconds>,v1=<key id>:<hex>", HMAC-SHA512 of "<t>.<raw body>"
 *    keyed with the webhook signing secret (PAYSTACK_WEBHOOK_SECRET, starts whsec_). Rejected if older than 5 minutes.
 *  - Legacy: header "x-paystack-signature", HMAC-SHA512 of the raw body keyed with the secret key.
 * Either way, settle() still asks Paystack directly before any code is released.
 */
export function validWebhookSignature(rawBody: string, headers: { modern: string | null; legacy: string | null }, nowMs = Date.now()): boolean {
  const whsec = process.env.PAYSTACK_WEBHOOK_SECRET;
  if (whsec && headers.modern) {
    const parts = headers.modern.split(',').map((x) => x.trim());
    const t = parts.find((x) => x.startsWith('t='))?.slice(2) ?? '';
    if (!/^\d+$/.test(t) || Math.abs(nowMs / 1000 - Number(t)) > 300) return false;
    const expected = crypto.createHmac('sha512', whsec).update(`${t}.${rawBody}`).digest('hex');
    return parts.filter((x) => x.startsWith('v1=')).some((x) => {
      const v = x.slice(3);
      return sameHex(expected, v.includes(':') ? v.slice(v.indexOf(':') + 1) : v);
    });
  }
  const sk = process.env.PAYSTACK_SECRET_KEY;
  if (sk && headers.legacy) return sameHex(crypto.createHmac('sha512', sk).update(rawBody).digest('hex'), headers.legacy);
  return false;
}
