import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSpeedOption, isSpeedAutoByDistance } from '../src/modules/food/orders/services/order.helpers.js';
import { sanitizeDeliverySpeedOptions } from '../src/modules/food/admin/services/admin.service.js';

test('delivery speed follows the distance only when the admin switched it on', () => {
    const options = sanitizeDeliverySpeedOptions([
        { id: 'eco', name: 'Eco', isDefault: true },
        { id: 'quick', name: 'Quick', maxDistanceKm: 5 },
        { id: 'fast', name: 'Fast', maxDistanceKm: '2' },
        { id: 'off', name: 'Off', maxDistanceKm: 1, isEnabled: false },
    ]);
    const auto = { autoSpeedByDistance: true, deliverySpeedOptions: options };
    const at = (km, id) => resolveSpeedOption(auto, id, '', km).id;
    assert.deepEqual([at(0.5), at(2), at(2.1), at(5), at(9)], ['fast', 'fast', 'quick', 'quick', 'eco']);
    assert.equal(at(9, 'fast'), 'eco', "the app's choice is ignored");
    assert.equal(at(0), 'eco', 'unknown distance -> default');
    assert.equal(resolveSpeedOption({ autoSpeedByDistance: true, deliverySpeedOptions: options.filter((o) => o.id !== 'eco') }, '', '', 40).id, 'quick');

    const manual = { deliverySpeedOptions: options };
    assert.equal(resolveSpeedOption(manual, 'fast', '', 40).id, 'fast');
    assert.equal(isSpeedAutoByDistance({ autoSpeedByDistance: true, deliverySpeedOptions: [{ id: 'a', name: 'A' }] }), false);
});
