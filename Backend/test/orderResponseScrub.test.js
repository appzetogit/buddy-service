import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOrderForClient, sanitizeOrderForExternal, stripInternalMoney } from '../src/modules/food/orders/services/order.helpers.js';

const order = () => ({
  _id: 'o1',
  order_id: 'ORD1',
  restaurantId: { _id: 'r1', restaurantName: 'R', accountNumber: '123', ifscCode: 'X', panNumber: 'P', fcmTokens: ['t'], ownerEmail: 'o@x.in', area: 'A' },
  userId: { _id: 'u1', name: 'U', phone: '99', email: 'u@x.in', fcmTokens: ['t'], walletBalance: 5 },
  platformProfit: 10, platformRevenue: 20, riderEarning: 30, restaurantSettlement: [{ payout: 1 }],
  dispatch: { status: 'accepted', offeredTo: ['p1', 'p2'] },
  pickups: [{ restaurantName: 'R', pickupOtp: '1234', billImageUrl: 'x' }],
});

test('normalised order keeps the restaurant/customer but drops bank, tax and push tokens, without touching the original', () => {
  const o = order();
  const out = normalizeOrderForClient(o);
  assert.equal(out.restaurantId.restaurantName, 'R');
  assert.equal(out.restaurantId.accountNumber, undefined);
  assert.equal(out.restaurantId.fcmTokens, undefined);
  assert.equal(out.userId.fcmTokens, undefined);
  assert.equal(out.userId.email, 'u@x.in');
  assert.deepEqual(o.restaurantId.fcmTokens, ['t']); // the caller's own object is intact
});

test('rider copy of an order: customer reduced to name/phone, platform profit gone', () => {
  const out = sanitizeOrderForExternal(order());
  assert.deepEqual(Object.keys(out.userId).sort(), ['_id', 'fullName', 'name', 'phone', 'profileImage']);
  assert.equal(out.restaurantId.ifscCode, undefined);
  assert.equal(out.platformProfit, undefined);
  assert.equal(out.platformRevenue, undefined);
});

test('customer order list: internal money, other riders and pickup codes are removed', () => {
  const out = stripInternalMoney(normalizeOrderForClient(order()));
  for (const k of ['platformProfit', 'platformRevenue', 'riderEarning', 'restaurantSettlement']) assert.equal(out[k], undefined);
  assert.equal(out.dispatch.offeredTo, undefined);
  assert.equal(out.dispatch.status, 'accepted');
  assert.equal(out.pickups[0].pickupOtp, undefined);
  assert.equal(out.pickups[0].billImageUrl, 'x');
});
