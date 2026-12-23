import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFeeGst } from '../src/utils/feeGst.js';

test('no rates set: nothing changes', () => {
  assert.deepEqual(computeFeeGst({ delivery: 40, platform: 5, packaging: 10 }, {}).feeGst, 0);
});
test('each charge gets its own GST on top', () => {
  const r = computeFeeGst({ delivery: 40, platform: 5, packaging: 20, handling: 10 }, { delivery: 18, platform: 18, packaging: 5, handling: 12 });
  assert.deepEqual(r, { deliveryGst: 7, platformFeeGst: 1, packagingGst: 1, handlingGst: 1, feeGst: 10 });
});
test('waived (zero) charge and bad rates give zero GST', () => {
  const r = computeFeeGst({ delivery: 0, platform: 5 }, { delivery: 18, platform: -3 });
  assert.equal(r.feeGst, 0);
  assert.equal(computeFeeGst({ delivery: 100 }, { delivery: 500 }).deliveryGst, 100); // capped at 100%
});
