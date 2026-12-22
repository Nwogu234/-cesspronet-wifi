import 'server-only';
import crypto from 'node:crypto';
import { domainAllowed } from './paydomain';

const API = 'https://api.paystack.co';

export function paymentMode(): 'paystack' | 'fake' {
  return process.env.PAYMENT_MODE === 'paystack' ? 'paystack' : 'fake';
}

/** True when the configured key would move real money. */
export function liveKey(): boolean {
  return /^(sk|rk)_live_/.test(process.env.PAYSTACK_SECRET_KEY ?? '');
}

const TEST_KEY = /^(sk|rk)_test_/;

/** The Paystack test key for staff test mode, if one is configured. Never a live key. */
function testKey(): string | null {
  const t = process.env.PAYSTACK_TEST_SECRET_KEY, main = process.env.PAYSTACK_SECRET_KEY;
  if (t && TEST_KEY.test(t)) return t;
  if (main && TEST_KEY.test(main)) return main;
  return null;
}

/** Test orders go through Paystack test mode when a test key is set, otherwise the pretend payment page. */
export function testPaymentsReady(): boolean {
  return paymentMode() === 'paystack' && testKey() !== null;
}

/** How this order is paid: real Paystack, Paystack test keys, or the pretend page. */
export function payVia(isTest: boolean): 'paystack' | 'fake' {
  if (paymentMode() === 'fake') return 'fake';
  return isTest && !testPaymentsReady() ? 'fake' : 'paystack';
}

function key(isTest = false): string {
  if (isTest) {
    const t = testKey();
    if (!t) throw new Error('No Paystack test key is set for test mode');
    return t;
  }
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
export async function startPayment(o: { reference: string; amountKobo: number; email: string; metadata: Record<string, string> }, isTest = false): Promise<string> {
  if (payVia(isTest) === 'fake') return `${siteUrl()}/pay/fake?reference=${encodeURIComponent(o.reference)}`;
  const res = await fetch(`${API}/transaction/initialize`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key(isTest)}`, 'Content-Type': 'application/json' },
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

export type Verified = { paid: boolean; amountKobo: number; currency: string; domain: 'live' | 'test' | null; raw: unknown };

export { domainAllowed };

/** Ask Paystack directly whether this reference was paid. The only source of truth for releasing a code. */
export async function verifyPayment(reference: string, isTest = false): Promise<Verified> {
  if (payVia(isTest) === 'fake') throw new Error('verifyPayment is not used in fake mode');
  const res = await fetch(`${API}/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${key(isTest)}` },
    cache: 'no-store',
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.status) return { paid: false, amountKobo: 0, currency: '', domain: null, raw: body };
  const d = body.data ?? {};
  const domain = d.domain === 'live' || d.domain === 'test' ? (d.domain as 'live' | 'test') : null;
  return {
    paid: d.status === 'success' && d.currency === 'NGN' && d.reference === reference && domainAllowed(domain, isTest),
    amountKobo: Number(d.amount) || 0,
    currency: String(d.currency ?? ''),
    domain,
    raw: { id: d.id, domain: d.domain ?? null, status: d.status, amount: d.amount, currency: d.currency, channel: d.channel, paid_at: d.paid_at, gateway_response: d.gateway_response },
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
  const whsecs = [process.env.PAYSTACK_WEBHOOK_SECRET, process.env.PAYSTACK_TEST_WEBHOOK_SECRET].filter(Boolean) as string[];
  if (whsecs.length && headers.modern) {
    const parts = headers.modern.split(',').map((x) => x.trim());
    const t = parts.find((x) => x.startsWith('t='))?.slice(2) ?? '';
    if (!/^\d+$/.test(t) || Math.abs(nowMs / 1000 - Number(t)) > 300) return false;
    const sigs = parts.filter((x) => x.startsWith('v1=')).map((x) => { const v = x.slice(3); return v.includes(':') ? v.slice(v.indexOf(':') + 1) : v; });
    return whsecs.some((whsec) => {
      const expected = crypto.createHmac('sha512', whsec).update(`${t}.${rawBody}`).digest('hex');
      return sigs.some((v) => sameHex(expected, v));
    });
  }
  // The test webhook is only a wake-up call: settle() verifies each order with the key that matches the order.
  const sks = [process.env.PAYSTACK_SECRET_KEY, process.env.PAYSTACK_TEST_SECRET_KEY].filter(Boolean) as string[];
  if (headers.legacy) return sks.some((sk) => sameHex(crypto.createHmac('sha512', sk).update(rawBody).digest('hex'), headers.legacy!));
  return false;
}
