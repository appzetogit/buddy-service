import { test } from 'node:test';
import assert from 'node:assert';
import { canCancel } from '../src/modules/food/orders/services/order-lifecycle.policy.js';

const pickupOrder = (orderStatus, ...pickups) => ({
    fulfillment: 'pickup',
    orderStatus,
    dispatch: { status: 'not_required' },
    pickups: pickups.map((status) => ({ status })),
});
const can = (role, order) => canCancel({ role, order }).allowed;

test('self pickup: user can cancel only until a restaurant accepts', () => {
    assert.ok(can('USER', pickupOrder('created', 'pending')));
    assert.ok(can('USER', pickupOrder('scheduled', 'pending')));
    for (const status of ['confirmed', 'preparing', 'ready_for_pickup']) {
        assert.ok(!can('USER', pickupOrder(status, 'accepted')), status);
    }
    // One of two restaurants has accepted while the overall status still says created.
    assert.ok(!can('USER', pickupOrder('created', 'accepted', 'pending')));
});

test('self pickup: restaurant and admin keep their cancel', () => {
    const accepted = pickupOrder('preparing', 'preparing');
    assert.ok(can('RESTAURANT', accepted));
    assert.ok(can('ADMIN', accepted));
});

test('delivery orders are unchanged', () => {
    const delivery = (orderStatus) => ({ fulfillment: 'delivery', orderStatus, dispatch: { status: 'accepted', deliveryPartnerId: 'r1' }, pickups: [{ status: 'pending' }] });
    assert.ok(can('USER', delivery('created'))); // rider accepted, restaurant not yet
    assert.ok(!can('USER', delivery('confirmed')));
});
