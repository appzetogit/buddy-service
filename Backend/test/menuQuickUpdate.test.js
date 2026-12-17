import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { FoodItem } from '../src/modules/food/admin/models/food.model.js';
import { SellerProduct } from '../src/modules/quick-commerce/seller/models/sellerProduct.model.js';
import { quickUpdateFoods } from '../src/modules/food/shared/quickUpdate.controller.js';
import { quickUpdateProducts } from '../src/modules/quick-commerce/controllers/quickUpdate.controller.js';

const oid = () => String(new mongoose.Types.ObjectId());
const mkRes = () => ({ code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });

test('food: price update skips variant items, toggle works', async (t) => {
  const calls = [];
  t.mock.method(FoodItem, 'updateOne', async (filter, update) => { calls.push({ filter, update }); return { matchedCount: filter['variants.0'] && filter._id === 'x' ? 0 : 1 }; });
  const rid = oid(); const a = oid(); const b = oid();
  const res = mkRes();
  await quickUpdateFoods({ body: { restaurantId: rid, items: [{ id: a, price: 120 }, { id: b, isAvailable: false }, { id: a, price: -1 }, { id: 'bad', price: 5 }] } }, res, assert.ifError);
  const d = res.body.data;
  assert.equal(d.updated, 2);
  assert.equal(d.failed.length, 2);
  assert.deepEqual(calls[0].update, { $set: { price: 120 } });
  assert.ok(calls[0].filter['variants.0']);
  assert.deepEqual(calls[1].update, { $set: { isAvailable: false } });
});

test('qc: sale price above price is rejected, single variant stays in sync', async (t) => {
  const saved = [];
  const prod = () => { const p = { price: 100, salePrice: 0, stock: 5, variants: [{ price: 100, salePrice: 0, stock: 5 }], async save() { saved.push(this); } }; return p; };
  t.mock.method(SellerProduct, 'findOne', async () => prod());
  const res = mkRes();
  await quickUpdateProducts({ body: { sellerId: oid(), items: [{ id: oid(), price: 150, stock: 9 }, { id: oid(), salePrice: 500 }, { id: oid(), active: false }] } }, res);
  assert.equal(res.body.result.updated, 2);
  assert.equal(res.body.result.failed.length, 1);
  assert.equal(saved[0].variants[0].price, 150);
  assert.equal(saved[0].stock, 9);
  assert.equal(saved[1].status, 'inactive');
});
