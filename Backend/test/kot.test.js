import test from 'node:test';
import assert from 'node:assert/strict';
import { buildKot, wrap, kotWidth } from '../src/modules/food/orders/services/kot.service.js';

const order = {
    order_id: 'FOD-123',
    restaurantId: { _id: 'r1', restaurantName: 'Kundan Sweets' },
    createdAt: '2026-12-16T09:00:00Z',
    orderStatus: 'preparing',
    items: [
        { name: 'Paneer Butter Masala Extra Special Family Pack With Gravy', variantName: 'Full', quantity: 2, price: 397, notes: 'less spicy', restaurantId: 'r1' },
        { name: 'Butter Naan', quantity: 4, price: 40 },
        { name: 'Other Kitchen Dish', quantity: 1, price: 99, restaurantId: 'r2' },
    ],
    restaurantNote: 'No onion',
    note: 'No onion',
    sendCutlery: false,
    pricing: { total: 1053 },
    deliveryAddress: { street: 'Secret Street', phone: '9999999999' },
};

test('paper width is 58 or 80, anything else means 80', () => {
    assert.equal(kotWidth('58'), 58);
    assert.equal(kotWidth(undefined), 80);
    assert.equal(kotWidth('999'), 80);
});

test('the slip starts with the SooperBuddy header', () => {
    const { lines } = buildKot(order, 'r1', 58);
    assert.deepEqual(lines.slice(0, 2).map((l) => l.text.trim()), ['SOOPERBUDDY ORDER', '='.repeat(24)]);
});

test('rider pickup OTP and customer name are printed; self pickup and cancelled get no code', () => {
    const withOtp = { ...order, customerName: 'Praneeti', pickupOtp: '4821' };
    const { text } = buildKot(withOtp, 'r1', 58);
    assert.match(text, /Order ID: SB123/);
    assert.match(text, /Name: Praneeti/);
    assert.match(text, /PICKUP OTP: 4821/);
    assert.match(text, /Share OTP with Rider/);
    assert.doesNotMatch(buildKot({ ...withOtp, fulfillment: 'pickup' }, 'r1').text, /4821/);
    assert.doesNotMatch(buildKot({ ...withOtp, orderStatus: 'cancelled_by_user' }, 'r1').text, /4821/);
});

test('no line is wider than the paper, on both sizes', () => {
    for (const [width, columns] of [[58, 24], [80, 36]]) {
        const kot = buildKot(order, 'r1', width);
        assert.equal(kot.columns, columns);
        assert.ok(kot.lines.every((l) => l.text.length <= columns), kot.text);
    }
});

test('only this kitchen gets its dishes, with quantity, variant and notes', () => {
    const { text, itemCount } = buildKot(order, 'r1', 80);
    assert.match(text, /2 x Paneer Butter Masala/);
    assert.match(text, /\(Full\)/);
    assert.match(text, /\* less spicy/);
    assert.match(text, /4 x Butter Naan/);
    assert.doesNotMatch(text, /Other Kitchen Dish/);
    assert.equal(itemCount, 6);
    assert.equal(buildKot(order, 'r2', 80).itemCount, 1);
});

test('never prints prices, phone or address; repeats no note', () => {
    const { text } = buildKot(order, 'r1', 58);
    assert.doesNotMatch(text, /397|1053|9999999999|Secret Street|₹/);
    assert.equal(text.match(/No onion/g).length, 1);
    assert.match(text, /Cutlery: NO/);
});

test('a second print by the same kitchen is marked REPRINT, another kitchen is not', () => {
    const printed = { ...order, kotPrints: [{ restaurantId: 'r1', at: new Date() }] };
    assert.match(buildKot(printed, 'r1', 58).text, /REPRINT 1/);
    assert.equal(buildKot(printed, 'r2', 58).reprint, false);
    assert.equal(buildKot(order, 'r1').reprint, false);
});

test('a cancelled order says so; long words are split', () => {
    assert.match(buildKot({ ...order, orderStatus: 'cancelled_by_user' }, 'r1').text, /DO NOT COOK/);
    assert.deepEqual(wrap('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
});

test('item note is printed indented under its dish and fits the paper', () => {
    const order = { restaurantId: 'r1', items: [{ name: 'Dal', quantity: 1, notes: 'no onion no garlic and very less oil please thank you' }] };
    const { lines } = buildKot(order, 'r1', 58);
    const at = lines.findIndex((l) => l.text.startsWith('  * no onion'));
    assert.ok(at > 0);
    assert.ok(lines[at + 1].text.startsWith('    '));
    assert.ok(lines.every((l) => l.text.length <= 24));
});
