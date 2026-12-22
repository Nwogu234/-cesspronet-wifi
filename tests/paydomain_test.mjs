// Which Paystack payments may release a code. Run: node --experimental-strip-types tests/paydomain_test.mjs
import assert from 'node:assert/strict';
import { domainAllowed } from '../src/lib/paydomain.ts';

// real order: only a live payment, and only when live mode is switched on
assert.equal(domainAllowed('live', false, true), true);
assert.equal(domainAllowed('test', false, true), false, 'test-card payment must not release a real code');
assert.equal(domainAllowed('live', false, false), false, 'live payment refused while live mode is off');
assert.equal(domainAllowed('test', false, false), false, 'preview with a test key must not release a real code');
// test order: only a test payment
assert.equal(domainAllowed('test', true, true), true);
assert.equal(domainAllowed('test', true, false), true);
assert.equal(domainAllowed('live', true, true), false, 'live payment must not be spent on a test order');
// fail closed
for (const d of [undefined, null, '', 'LIVE', 'Test', 0, {}]) {
  assert.equal(domainAllowed(d, false, true), false, `real order, domain ${String(d)}`);
  assert.equal(domainAllowed(d, true, true), false, `test order, domain ${String(d)}`);
}
console.log('PASS payment domain must match the order');
