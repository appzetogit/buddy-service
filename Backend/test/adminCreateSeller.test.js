import test from 'node:test';
import assert from 'node:assert/strict';
import { Seller } from '../src/modules/quick-commerce/seller/models/seller.model.js';
import { createAdminSeller } from '../src/modules/quick-commerce/controllers/adminSellerEdit.controller.js';

const res = () => ({ code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const full = {
  name: 'Owner', shopName: 'Shop', phone: '9876543210', lat: '22.7', lng: '75.8', address: 'Indore',
  shopInfo: { zoneId: '6b2561b9c8b3cdfd6f721fb4' },
};

test('admin add seller needs name, shop, phone, zone and location', async () => {
  for (const drop of ['name', 'shopName', 'phone', 'lat']) {
    const r = res();
    await createAdminSeller({ body: { ...full, [drop]: undefined } }, r);
    assert.equal(r.code, 400, drop);
  }
});

test('admin add seller refuses a phone that another seller already has', async (t) => {
  t.mock.method(Seller, 'exists', async () => ({ _id: 1 }));
  const r = res();
  await createAdminSeller({ body: full }, r);
  assert.equal(r.code, 409);
});

test('admin add seller creates an approved seller with a placeholder email', async (t) => {
  t.mock.method(Seller, 'exists', async () => null);
  let saved;
  t.mock.method(Seller.prototype, 'save', async function () { saved = this; return this; });
  const r = res();
  await createAdminSeller({ body: full }, r);
  assert.equal(r.code, 201, JSON.stringify(r.body));
  assert.equal(saved.approvalStatus, 'approved');
  assert.equal(saved.email, 'seller9876543210@seller.local');
  assert.equal(saved.shopInfo.zoneId.toString(), full.shopInfo.zoneId);
  assert.deepEqual(saved.location.coordinates, [75.8, 22.7]);
});
