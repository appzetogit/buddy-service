import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAdminSellerSet } from '../src/modules/quick-commerce/controllers/adminSellerEdit.controller.js';

test('only sent, allowed fields end up in the update', () => {
  const s = buildAdminSellerSet({ shopName: ' Fresh ', bankInfo: { ifscCode: 'abc', evil: 1 }, role: 'ADMIN', documents: { gstRegistered: 'true', fssaiExpiry: '' } });
  assert.deepEqual(s, { shopName: 'Fresh', 'bankInfo.ifscCode': 'abc', 'documents.gstRegistered': true, 'documents.fssaiExpiry': null });
});
test('bad input is refused', () => {
  assert.throws(() => buildAdminSellerSet({ email: 'nope' }));
  assert.throws(() => buildAdminSellerSet({ phone: '123' }));
  assert.throws(() => buildAdminSellerSet({ shopName: ' ' }));
  assert.throws(() => buildAdminSellerSet({ shopInfo: { shopImage: 'javascript:alert(1)' } }));
  assert.throws(() => buildAdminSellerSet({ lat: 'x', lng: 1 }));
});
test('location needs both lat and lng; address alone is fine', () => {
  const s = buildAdminSellerSet({ lat: 22.7, lng: 75.8, address: 'MG Road' });
  assert.deepEqual(s['location.coordinates'], [75.8, 22.7]);
  assert.deepEqual(Object.keys(buildAdminSellerSet({ address: 'X' })), ['location.address', 'location.formattedAddress']);
});
