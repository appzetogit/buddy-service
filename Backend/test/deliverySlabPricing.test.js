import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slabStandardFee, modeFeeModifier, computeEta, buildSpeedQuotes, normalizeDeliveryPricing,
} from '../src/utils/deliverySlabPricing.js';

test('PDF sample table: standard and priority fees', () => {
  const cases = [[2, 40, 60], [5, 60, 80], [7, 80, 100], [8.5, 100, 120], [9.78, 106, 126], [10.2, 110, 130]];
  for (const [km, std, pri] of cases) {
    assert.equal(slabStandardFee(km), std, `std ${km}`);
    assert.equal(slabStandardFee(km) + modeFeeModifier('priority'), pri, `pri ${km}`);
  }
});

test('flat slab covers 7.01 - 9.2 km, ceil rounding option', () => {
  assert.equal(slabStandardFee(7.01), 100);
  assert.equal(slabStandardFee(9.2), 100);
  assert.equal(slabStandardFee(9.78, { rounding: 'ceil' }), 110);
  assert.equal(slabStandardFee(0), 40);
  assert.equal(slabStandardFee(undefined), 40);
});

test('ETA for 9.78 km: 20 prep + 17.6 travel + 3 handover = 40.6', () => {
  const at = (mode) => computeEta({ prepMinutes: 20, km: 9.78, mode });
  assert.equal(at('standard').label, '40-50 mins');
  assert.equal(at('priority').label, '35-45 mins');
  assert.equal(at('saver').label, '50-60 mins');
  assert.equal(at('standard').exactMinutes, 40.6);
});

test('speed quotes: off by default, only mode-tied options, ETA follows distance', () => {
  const opts = [{ id: 'a', speedMode: 'priority' }, { id: 'b', speedMode: '' }];
  assert.deepEqual(buildSpeedQuotes(opts, { km: 5, prepMinutes: 20 }, {}), []);
  const near = buildSpeedQuotes(opts, { km: 2, prepMinutes: 20 }, { enabled: true });
  const far = buildSpeedQuotes(opts, { km: 9.78, prepMinutes: 20 }, { enabled: true });
  assert.equal(near.length, 1);
  assert.equal(near[0].feeModifier, 20);
  assert.notEqual(near[0].time, far[0].time);
});

test('normalize keeps slabs in order and clamps junk', () => {
  const c = normalizeDeliveryPricing({ baseKm: 5, flatFromKm: 2, flatToKm: 1, baseFee: 'x' });
  assert.ok(c.flatFromKm >= c.baseKm && c.flatToKm >= c.flatFromKm);
  assert.equal(c.baseFee, 40);
  assert.equal(c.enabled, false);
});

test('admin-panel copy of the pricing util is identical to the server one', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(
    read('../src/utils/deliverySlabPricing.js'),
    read('../../Frontend/src/shared/utils/deliverySlabPricing.js'),
  );
});

test('base fee source defaults to the existing Distance Rules', () => {
  assert.equal(normalizeDeliveryPricing({ enabled: true }).baseFeeSource, 'rules');
  assert.equal(normalizeDeliveryPricing({ baseFeeSource: 'slabs' }).baseFeeSource, 'slabs');
});
