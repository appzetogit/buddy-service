import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPrepExtension } from '../src/modules/quick-commerce/utils/prepExtend.helpers.js';

test('single store: adds minutes and moves the customer time', () => {
  const o = { estimatedTime: 20, deliveryTime: '20 mins', pickups: [] };
  assert.equal(applyPrepExtension(o, undefined, 10), 10);
  assert.equal(o.prepExtraMinutes, 10);
  assert.equal(o.estimatedTime, 30);
  assert.equal(o.deliveryTime, '30 mins');
});

test('only the label is set: minutes are taken from it', () => {
  const o = { estimatedTime: null, deliveryTime: '10 mins', pickups: [] };
  applyPrepExtension(o, undefined, 5);
  assert.equal(o.estimatedTime, 15);
});

test('multi store: a faster store adding time does not delay the order', () => {
  const a = { prepExtraMinutes: 0 };
  const b = { prepExtraMinutes: 20 };
  const o = { estimatedTime: 40, prepExtraMinutes: 20, pickups: [a, b] };
  assert.equal(applyPrepExtension(o, a, 10), 0);
  assert.equal(o.prepExtraMinutes, 20);
  assert.equal(o.estimatedTime, 40);
  assert.equal(applyPrepExtension(o, a, 15), 5);
  assert.equal(o.estimatedTime, 45);
});

test('limits: 30 per tap, 60 per store', () => {
  const o = { estimatedTime: 20, pickups: [] };
  assert.throws(() => applyPrepExtension(o, undefined, 31), /1 to 30/);
  applyPrepExtension(o, undefined, 30);
  applyPrepExtension(o, undefined, 30);
  assert.throws(() => applyPrepExtension(o, undefined, 1), /Only 0 more/);
});

test('no time info at all: still records the extra, nothing to shift', () => {
  const o = { pickups: [] };
  assert.equal(applyPrepExtension(o, undefined, 5), 5);
  assert.equal(o.estimatedTime, undefined);
});

test('taking time back moves the customer time back, never below nothing added', () => {
  const o = { estimatedTime: 20, deliveryTime: '20 mins', pickups: [] };
  applyPrepExtension(o, undefined, 15);
  assert.equal(applyPrepExtension(o, undefined, -5), -5);
  assert.equal(o.prepExtraMinutes, 10);
  assert.equal(o.estimatedTime, 30);
  assert.equal(o.deliveryTime, '30 mins');
  assert.throws(() => applyPrepExtension(o, undefined, -15), /Only 10 minutes/);
  assert.throws(() => applyPrepExtension({ pickups: [] }, undefined, -5), /No extra time/);
});
