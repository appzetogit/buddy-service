/**
 * Scheduled deliveries: the restaurant is asked 30 minutes ahead, riders get the order 15 minutes ahead.
 * Run: node test/scheduled-rider-release.test.js
 */
import assert from 'node:assert/strict';

import { isHeldFromRiders, riderReleaseAt } from '../src/modules/food/orders/services/order-lifecycle.policy.js';
import { huntStartedAt } from '../src/modules/food/orders/services/dispatchWait.service.js';

const slot = new Date('2026-01-15T09:00:00.000Z');
const at = (hhmm) => new Date(`2026-01-15T${hhmm}:00.000Z`).getTime();
const order = (orderStatus, extra = {}) => ({ scheduledAt: slot, fulfillment: 'delivery', orderStatus, ...extra });

// Before 8:45 nobody gets it, however far the restaurant is.
for (const s of ['scheduled', 'created', 'confirmed', 'preparing', 'ready_for_pickup']) {
  assert.equal(isHeldFromRiders(order(s), at('08:44')), true, s);
}
// From 8:45 it goes out, but only once the restaurant has accepted.
assert.equal(isHeldFromRiders(order('confirmed'), at('08:45')), false);
assert.equal(isHeldFromRiders(order('created'), at('08:50')), true);

// Instant and self-pickup orders are never held.
assert.equal(isHeldFromRiders({ orderStatus: 'created' }, at('08:00')), false);
assert.equal(isHeldFromRiders(order('created', { fulfillment: 'pickup' }), at('08:00')), false);

// The "no rider" clock starts when riders get the order, not when the restaurant was asked.
const history = [{ to: 'created', at: new Date(at('08:30')) }];
const placed = { createdAt: new Date(at('06:00')), statusHistory: history };
assert.equal(huntStartedAt({ ...placed }), at('08:30'));
assert.equal(huntStartedAt(order('confirmed', placed)), riderReleaseAt(order('confirmed')));
assert.equal(
  huntStartedAt(order('confirmed', { ...placed, dispatch: { riderReleasedAt: new Date(at('08:49')) } })),
  at('08:49'),
);

console.log('scheduled-rider-release: all assertions passed');
process.exit(0);
