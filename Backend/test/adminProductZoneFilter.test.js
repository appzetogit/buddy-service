import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Seller } from '../src/modules/quick-commerce/seller/models/seller.model.js';
import { SellerProduct } from '../src/modules/quick-commerce/seller/models/sellerProduct.model.js';
import { getAdminProducts } from '../src/modules/quick-commerce/controllers/admin.controller.js';

// Writes data: runs only against an explicit throwaway database, never the one in .env.
const uri = process.env.TEST_MONGODB_URI;
const opts = { skip: uri ? false : 'set TEST_MONGODB_URI to run' };
const id = () => new mongoose.Types.ObjectId();
const names = (query) => new Promise((resolve, reject) => {
  const res = { status() { return this; }, json: (b) => resolve(b.result.items.map((p) => p.name).sort()) };
  getAdminProducts({ query }, res).catch(reject);
});

before(async () => { if (uri) { await mongoose.connect(uri); await mongoose.connection.dropDatabase(); } });
after(async () => { if (uri) await mongoose.disconnect(); });

test('admin products: zone filter goes by the seller zone and combines with the other filters', opts, async () => {
  const [north, south, empty, a, b, c] = [id(), id(), id(), id(), id(), id()];
  await Seller.collection.insertMany([
    { _id: a, shopName: 'A', shopInfo: { zoneId: north } }, { _id: b, shopName: 'B', shopInfo: { zoneId: north } }, { _id: c, shopName: 'C', shopInfo: { zoneId: south } },
  ]);
  await SellerProduct.collection.insertMany([[a, 'soap a'], [b, 'soap b'], [b, 'rice b'], [c, 'soap c']].map(([sellerId, name]) => ({ sellerId, name, slug: name, status: 'active', isActive: true })));
  assert.equal((await names({})).length, 4);
  assert.deepEqual(await names({ zoneId: String(north) }), ['rice b', 'soap a', 'soap b']);
  assert.deepEqual(await names({ zoneId: String(north), search: 'soap' }), ['soap a', 'soap b']);
  assert.deepEqual(await names({ zoneId: String(north), sellerId: String(b) }), ['rice b', 'soap b']);
  assert.deepEqual(await names({ zoneId: String(south), sellerId: String(b) }), [], 'a seller of another zone shows nothing');
  assert.deepEqual(await names({ zoneId: String(empty) }), [], 'a zone without sellers must not show everything');
});
