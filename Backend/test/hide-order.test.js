import test from 'node:test';
import assert from 'node:assert/strict';
import { canHideOrder } from '../src/core/admin/hideOrder.js';

test('canHideOrder tells finished orders (hide directly) from live ones (cancel first, then hide)', () => {
    for (const orderStatus of ['delivered', 'cancelled', 'cancelled_by_admin', 'cancelled_by_user', 'rejected_by_restaurant']) {
        assert.ok(canHideOrder({ orderStatus }), orderStatus);
    }
    for (const orderStatus of ['created', 'scheduled', 'confirmed', 'preparing', 'picked_up', '']) {
        assert.ok(!canHideOrder({ orderStatus }), orderStatus);
    }
    assert.ok(canHideOrder({ orderStatus: 'created', payment: { status: 'failed' } }));
    assert.ok(canHideOrder({ orderStatus: 'confirmed', workflowStatus: 'DELIVERED' }));
});
