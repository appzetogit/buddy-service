import test from 'node:test';
import assert from 'node:assert/strict';
import { extendPrepTimer, shiftCustomerEta, prepDelayMinutes } from '../src/modules/food/orders/services/order-lifecycle.policy.js';

const t0 = new Date('2026-12-16T10:00:00Z');
const at = (m) => new Date(t0.getTime() + m * 60000);

test('adds time to a running clock', () => {
    const pickup = { status: 'preparing', prepStartedAt: t0, prepDueAt: at(20) };
    const order = { prepStartedAt: t0, prepDueAt: at(20), pickups: [pickup] };
    assert.equal(extendPrepTimer(order, pickup, 10, at(5)), 10);
    assert.deepEqual(order.prepDueAt, at(30));
    assert.equal(pickup.prepExtraMinutes, 10);
    assert.equal(order.prepExtraMinutes, 10);
});

test('a late kitchen gets the minutes from now and stops being late', () => {
    const pickup = { status: 'preparing', prepStartedAt: t0, prepDueAt: at(20) };
    const order = { prepStartedAt: t0, prepDueAt: at(20), pickups: [pickup] };
    assert.equal(extendPrepTimer(order, pickup, 5, at(27)), 12);
    assert.deepEqual(pickup.prepDueAt, at(32));
    assert.equal(prepDelayMinutes(order, at(28)), 0);
});

test('multi restaurant: a faster kitchen adding time does not delay the order', () => {
    const fast = { status: 'preparing', prepDueAt: at(10) };
    const slow = { status: 'preparing', prepDueAt: at(30) };
    const order = { prepDueAt: at(30), pickups: [fast, slow] };
    assert.equal(extendPrepTimer(order, fast, 5, at(2)), 0);
    assert.deepEqual(order.prepDueAt, at(30));
    assert.equal(slow.prepExtraMinutes, undefined);
});

test('order without pickup rows (old orders)', () => {
    const order = { pickups: [] };
    extendPrepTimer(order, undefined, 10, t0);
    assert.deepEqual(order.prepDueAt, at(10));
    assert.equal(order.prepExtraMinutes, 10);
});

test('customer promised time moves with the delay', () => {
    const range = { estimatedTime: 30, deliveryTime: '25–35 mins' };
    shiftCustomerEta(range, 10, t0);
    assert.deepEqual(range, { estimatedTime: 40, deliveryTime: '35–45 mins' });

    const odd = { estimatedTime: 60, deliveryTime: 'About 1 hour' };
    shiftCustomerEta(odd, 5, t0);
    assert.equal(odd.deliveryTime, '65 mins');

    const later = { estimatedTime: 30, deliveryTime: '30 mins', scheduledAt: at(500) };
    shiftCustomerEta(later, 10, t0);
    assert.equal(later.estimatedTime, 30);

    const none = { estimatedTime: 30, deliveryTime: '30 mins' };
    shiftCustomerEta(none, 0, t0);
    assert.equal(none.deliveryTime, '30 mins');
});
