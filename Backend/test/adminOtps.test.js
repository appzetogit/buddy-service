import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAdminOtps } from '../src/modules/common/utils/adminOtps.js';

test('multi restaurant order: one pickup code per restaurant plus the customer code', () => {
  const list = buildAdminOtps({
    pickups: [
      { restaurantName: 'A', pickupOtp: '1111', pickupOtpVerified: true },
      { restaurantName: 'B', pickupOtp: '2222' },
      { restaurantName: 'C', pickupOtp: '3333', permanentlyDropped: true },
    ],
    deliveryOtp: '9999',
    deliveryVerification: { dropOtp: { verified: false } },
  });
  assert.deepEqual(list.map((o) => [o.label, o.code, o.verified]), [
    ['Restaurant pickup OTP - A', '1111', true],
    ['Restaurant pickup OTP - B', '2222', false],
    ['Customer drop OTP', '9999', false],
  ]);
});

test('single marketplace shop, delivered: archived drop code still shows as verified', () => {
  const list = buildAdminOtps({ pickupOtp: '4444', pickupOtpVerified: true, deliveryOtp: '', deliveryOtpArchive: '5555', orderStatus: 'delivered' }, { shopRole: 'seller', singleShopName: 'Milk Shop' });
  assert.deepEqual(list.map((o) => [o.role, o.label, o.code, o.verified]), [
    ['seller', 'Shop pickup OTP - Milk Shop', '4444', true],
    ['customer', 'Customer drop OTP', '5555', true],
  ]);
});

test('two drivers: a drop code per driver instead of one shared code', () => {
  const list = buildAdminOtps({ legs: [{ legIndex: 0, otp: '1212', otpVerified: true }, { legIndex: 1, otp: '3434' }], deliveryOtp: '0000' });
  assert.deepEqual(list.map((o) => [o.label, o.code]), [['Customer drop OTP - driver 1', '1212'], ['Customer drop OTP - driver 2', '3434']]);
});

test('nothing to show', () => {
  assert.deepEqual(buildAdminOtps({}), []);
  assert.deepEqual(buildAdminOtps(null), []);
});

test('old delivered order without a saved drop code gets a note, not an empty gap', () => {
  const list = buildAdminOtps({ orderStatus: 'delivered', deliveryOtp: '' });
  assert.equal(list.length, 1);
  assert.equal(list[0].code, '');
  assert.match(list[0].note, /not saved/);
  assert.deepEqual(buildAdminOtps({ orderStatus: 'preparing', deliveryOtp: '' }), []);
});
