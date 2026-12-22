// Pure rule, no imports, so tests/paydomain_test.mjs can load it directly.
/**
 * May a payment from this Paystack domain release a code for this kind of order?
 * A real order needs a live payment AND live mode switched on (PAYSTACK_ALLOW_LIVE=1); a test order needs a test payment.
 * Anything else, including a missing domain, is refused. This is what stops a test-card payment (for example on a
 * preview deployment that shares the database but holds a test key) from ever releasing a real code.
 */
export function domainAllowed(domain: unknown, isTest: boolean, allowLive = process.env.PAYSTACK_ALLOW_LIVE === '1'): boolean {
  if (isTest) return domain === 'test';
  return domain === 'live' && allowLive;
}
