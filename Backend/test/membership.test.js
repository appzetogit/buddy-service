import test from 'node:test';
import assert from 'node:assert/strict';
import { computeWaiver, durationDays, normalizeBenefits } from '../src/core/membership/membership.catalog.js';

const benefits = normalizeBenefits({
  food: { enabled: true, charges: ['delivery', 'platformFee', 'bogus'], maxOrders: 3 },
  quick: { enabled: true, charges: ['delivery', 'multiStore'] },
  taxi: { enabled: true, charges: [] },
});

test('durations: day / week / month, invalid gives 0', () => {
  assert.equal(durationDays(1, 'day'), 1);
  assert.equal(durationDays(2, 'week'), 14);
  assert.equal(durationDays(3, 'month'), 90);
  assert.equal(durationDays(0, 'day'), 0);
  assert.equal(durationDays(1, 'year'), 0);
});

test('benefits keep only known charges; a service with no charge is off', () => {
  assert.deepEqual(benefits.food.charges, ['delivery', 'platformFee']);
  assert.equal(benefits.taxi.enabled, false);
  assert.equal(benefits.parcel.enabled, false);
});

test('waiver covers only the ticked charges', () => {
  const w = computeWaiver({ benefits, usage: {} }, 'food', { delivery: 40, platformFee: 5, packaging: 10 });
  assert.deepEqual(w.waived, { delivery: 40, platformFee: 5 });
  assert.equal(w.total, 45);
  assert.equal(w.remaining, 3);
});

test('limit reached means nothing is free', () => {
  const w = computeWaiver({ benefits, usage: { food: 3 } }, 'food', { delivery: 40 });
  assert.equal(w.total, 0);
  assert.equal(w.limitReached, true);
});

test('no limit configured is unlimited; other service not in plan gives nothing', () => {
  assert.equal(computeWaiver({ benefits, usage: { quick: 999 } }, 'quick', { delivery: 30 }).total, 30);
  assert.equal(computeWaiver({ benefits, usage: {} }, 'taxi', { platformFee: 9 }).total, 0);
});

import { savePlan } from '../src/core/membership/membership.service.js';

const okBody = () => ({
  name: 'Gold', tier: 'gold', price: 199, durationValue: 1, durationUnit: 'month',
  benefits: { food: { enabled: true, charges: ['delivery'], maxOrders: 5 } },
});

test('savePlan refuses bad plans before touching the database', async () => {
  await assert.rejects(savePlan({ ...okBody(), name: ' ' }), /name/i);
  await assert.rejects(savePlan({ ...okBody(), price: 0 }), /Price/);
  await assert.rejects(savePlan({ ...okBody(), durationUnit: 'year' }), /Duration/);
  await assert.rejects(savePlan({ ...okBody(), benefits: {} }), /at least one charge/);
  await assert.rejects(savePlan({ ...okBody(), audience: 'selected', allowedUserIds: [] }), /Pick at least one customer/);
});

test('zone plan needs at least one zone', async () => {
  await assert.rejects(savePlan({ ...okBody(), audience: 'zones', zones: {} }), /at least one zone/);
});
