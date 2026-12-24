import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuickKot, sellerItemsFor, sellerPickupOtp } from '../src/modules/quick-commerce/services/quickKot.service.js';

const order = {
    orderId: 'QC-1001',
    createdAt: '2026-12-24T09:00:00Z',
    orderStatus: 'confirmed',
    customerName: 'Praneeti',
    note: 'Pack carefully',
    pickupOtp: '4821',
    items: [
        { type: 'quick', sourceId: 's1', name: 'Amul Milk Tetra Pack Full Cream', variantName: '1 L', quantity: 2, price: 70 },
        { type: 'quick', sourceId: 's2', name: 'Other Seller Item', quantity: 1, price: 10 },
        { type: 'food', sourceId: 'r1', name: 'Pizza', quantity: 1, price: 99 },
    ],
    deliveryAddress: { street: 'Secret Street', phone: '9999999999' },
    pricing: { total: 999 },
};

test('only this seller\'s quick items are on the slip', () => {
    assert.equal(sellerItemsFor(order, 's1').length, 1);
    const { text, itemCount } = buildQuickKot(order, 's1', 58);
    assert.equal(itemCount, 2);
    assert.match(text, /2 x Amul Milk/);
    assert.doesNotMatch(text, /Other Seller|Pizza|Secret Street|9999999999|999/);
});

test('header, customer, note and pickup OTP are printed', () => {
    const { text, lines } = buildQuickKot(order, 's1', 80);
    assert.match(lines[0].text, /SOOPERBUDDY/);
    assert.match(buildQuickKot({ ...order, shopName: 'Mega Shop' }, 's1').text, /Mega Shop/);
    assert.match(text, /Thank you for choosing/);
    assert.match(text, /Order ID: QC-1001/);
    assert.match(text, /Name: Praneeti/);
    assert.match(text, /Notes: Pack carefully/);
    assert.match(text, /PICKUP OTP: 4821/);
});

test('multi-store order uses this seller\'s own stop OTP; cancelled gets no OTP; reprint is labelled', () => {
    const multi = { ...order, pickups: [{ restaurantId: 's1', pickupOtp: '1111' }, { restaurantId: 's2', pickupOtp: '2222' }] };
    assert.equal(sellerPickupOtp(multi, 's1'), '1111');
    assert.doesNotMatch(buildQuickKot(multi, 's1').text, /2222/);
    const cancelled = buildQuickKot({ ...order, orderStatus: 'cancelled_by_user' }, 's1');
    assert.doesNotMatch(cancelled.text, /4821/);
    assert.match(cancelled.text, /CANCELLED/);
    assert.match(buildQuickKot(order, 's1', 80, new Date(), 2).text, /REPRINT 2/);
});

test('no line is longer than the paper columns', () => {
    for (const w of [58, 80]) {
        const k = buildQuickKot(order, 's1', w);
        assert.ok(k.lines.every((l) => l.text.length <= k.columns));
    }
});
