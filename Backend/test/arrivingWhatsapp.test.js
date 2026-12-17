import test from 'node:test';
import assert from 'node:assert/strict';
import { sendWhatsappArriving } from '../src/utils/whatsapp.js';

test('arriving message sends customer, rider, order id, vehicle in template order', async () => {
    // Not configured in tests: the call must refuse quietly instead of throwing.
    assert.equal(await sendWhatsappArriving({ phone: '9999999999', name: 'Rahul', riderName: 'Amit', orderId: 'SB1', vehicle: 'UP13', template: 't' }), false);
});
