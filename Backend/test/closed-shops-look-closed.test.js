// Needs TEST_MONGODB_URI (a throwaway database). Without it only the pure checks run.
import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { isStoreOpenAt } from '../src/modules/quick-commerce/utils/timeFormat.helpers.js';
import { isStoreOpenAt as webIsStoreOpenAt } from '../../Frontend/src/shared/utils/timeFormat.js';
import { getRestaurantOrderableStatus } from '../src/modules/food/shared/utils/restaurantAvailability.js';

const everyDay = (o) => Object.fromEntries(
  ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => [d, { isOpen: true, ...o }]),
);

test('a restaurant outside its hours, on a closed day or switched off is not orderable', () => {
  const at = (h, m = 0) => new Date(2027, 0, 4, h, m);
  const r = { status: 'approved', isAcceptingOrders: true, outletTimings: everyDay({ openingTime: '10:00', closingTime: '21:30' }) };
  assert.equal(getRestaurantOrderableStatus(r, at(12)).isOrderable, true);
  assert.equal(getRestaurantOrderableStatus(r, at(21, 31)).reason, 'outside-hours');
  assert.equal(getRestaurantOrderableStatus(r, at(9, 59)).isOrderable, false);
  assert.equal(getRestaurantOrderableStatus({ ...r, isAcceptingOrders: false }, at(12)).reason, 'not-accepting-orders');
  assert.equal(getRestaurantOrderableStatus({ ...r, outletTimings: everyDay({ isOpen: false }) }, at(12)).reason, 'day-closed');
});

test('shop hours written as "8 AM - 8 PM" are read, not treated as always open', () => {
  const ist = (h, m = 0) => new Date(Date.UTC(2027, 0, 4, h, m) - 5.5 * 3600e3);
  for (const hours of ['8 AM - 8 PM', '8:00 AM - 8:00 PM', '08:00 - 20:00', '8am to 8pm']) {
    for (const open of [isStoreOpenAt, webIsStoreOpenAt]) {
      assert.deepEqual([7, 12, 21].map((h) => open(hours, ist(h))), [false, true, false], hours);
    }
  }
});

const uri = process.env.TEST_MONGODB_URI;
test('with a database', { skip: !uri }, async (t) => {
  await mongoose.connect(uri);
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

  await t.test('8:30 PM is saved as 20:30, an unreadable time is refused', async () => {
    const { upsertOutletTimingsForRestaurant: save } = await import('../src/modules/food/restaurant/services/outletTimings.service.js');
    const id = new mongoose.Types.ObjectId();
    const { outletTimings } = await save(id, everyDay({ openingTime: '9:05 AM', closingTime: '8:30 PM' }));
    assert.deepEqual(outletTimings.Monday, { isOpen: true, openingTime: '09:05', closingTime: '20:30' });
    await assert.rejects(save(id, everyDay({ openingTime: '09:00', closingTime: 'late' })), /not a valid time/);
  });

  await t.test('cart and store page say closed when the seller is off or outside hours', async () => {
    const { Seller } = await import('../src/modules/quick-commerce/seller/models/seller.model.js');
    const { getCart } = await import('../src/modules/quick-commerce/controllers/cart.controller.js');
    const { getStoreDetails } = await import('../src/modules/quick-commerce/controllers/catalog.controller.js');
    const db = mongoose.connection.db;
    const call = (fn, req) => new Promise((resolve, reject) => {
      const res = { setHeader() {}, set() {}, status() { return res; }, json: resolve };
      Promise.resolve(fn({ headers: {}, query: {}, body: {}, params: {}, ...req }, res)).catch(reject);
    });
    const { QuickProduct } = await import('../src/modules/quick-commerce/models/product.model.js');
    const { QuickCart } = await import('../src/modules/quick-commerce/models/cart.model.js');
    const sellerId = new mongoose.Types.ObjectId(); const productId = new mongoose.Types.ObjectId();
    await db.collection(Seller.collection.name).insertOne({ _id: sellerId, shopName: 'S', isAcceptingOrders: true, shopInfo: { openingHours: '12:00 AM - 11:59 PM' } });
    await db.collection(QuickProduct.collection.name).insertOne({ _id: productId, sellerId, name: 'P', price: 10, stock: 5, isActive: true, status: 'active', approvalStatus: 'approved' });
    await db.collection(QuickCart.collection.name).insertOne({ sessionId: 'sess-1', items: [{ productId, quantity: 1, unitPrice: 10 }] });
    const both = async () => {
      const cart = await call(getCart, { headers: { 'x-quick-session': 'sess-1' } });
      const items = cart.result?.items || cart.items || cart.data?.items;
      const store = await call(getStoreDetails, { params: { storeId: String(sellerId) } });
      return [items[0].isShopOpen, store.result.isOpen];
    };
    const now = new Date(Date.now() + 5.5 * 3600e3).getUTCHours();
    const hm = (h) => `${String((h + 24) % 24).padStart(2, '0')}:00`;
    if (now !== 23) assert.deepEqual(await both(), [true, true]);
    await Seller.updateOne({ _id: sellerId }, { $set: { 'shopInfo.openingHours': `${hm(now + 2)} - ${hm(now + 3)}` } });
    assert.deepEqual(await both(), [false, false]);
    await Seller.updateOne({ _id: sellerId }, { $set: { 'shopInfo.openingHours': '00:00 - 00:00', isAcceptingOrders: false } });
    assert.deepEqual(await both(), [false, false]);
  });
});
