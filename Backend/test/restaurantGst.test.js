/** Food GST only for restaurants with a GST number. DB part: TEST_MONGODB_URI=mongodb://.../x_test */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

const GSTIN = '05ABCDE1234F1Z5';
let mongoose; let gst; let pricing; let orders; let policy; let invoice; let billing; let verification;
const M = {};
before(async () => {
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri || 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  gst = await import('../src/utils/feeGst.js');
  policy = await import('../src/modules/food/orders/services/order-lifecycle.policy.js');
  invoice = await import('../src/modules/common/invoice/orderInvoiceModel.js');
  if (skip) return;
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  pricing = await import('../src/modules/food/orders/services/order-pricing.service.js');
  orders = await import('../src/modules/food/orders/services/order.service.js');
  billing = await import('../src/modules/common/statement/buddyBilling.service.js');
  verification = await import('../src/core/verification/verification.service.js');
  ({ FoodRestaurant: M.Restaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js'));
  ({ FoodItem: M.Item } = await import('../src/modules/food/admin/models/food.model.js'));
  ({ FoodFeeSettings: M.Fees } = await import('../src/modules/food/admin/models/feeSettings.model.js'));
  ({ FoodOrder: M.Order } = await import('../src/modules/food/orders/models/order.model.js'));
  ({ FoodUserWallet: M.Wallet } = await import('../src/modules/food/user/models/userWallet.model.js'));
  await mongoose.connect(uri);
  await mongoose.connection.db.dropDatabase();
});
after(async () => {
  if (!skip) {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
  setTimeout(() => process.exit(), 200).unref();
});

test('only a real GSTIN counts', () => {
  assert.deepEqual([GSTIN, ` ${GSTIN.toLowerCase()} `, '', null, 'NA', '05ABCDE1234F1Z'].map(gst.isGstin), [true, true, false, false, false, false]);
});

test('the split always adds up to the GST on the whole', () => {
  for (const amounts of [[101, 57, 33], [10, 10, 10], [0, 99], [0, 0], [333.33, 0, 12.5]]) {
    const parts = gst.splitGst(amounts, 5);
    assert.equal(parts.reduce((a, b) => a + b, 0), Math.round(amounts.reduce((a, b) => a + b, 0) * 0.05));
    amounts.forEach((a, i) => { if (!a) assert.equal(parts[i], 0); });
  }
});

const mixed = {
  tax: 13, foodTax: 5, feeGst: 8, deliveryGst: 5, platformFeeGst: 2, packagingGst: 1, subtotal: 200, foodSubtotal: 200, packagingFee: 20,
  restaurantGroups: [
    { restaurantId: 'a', subtotal: 100, packagingFee: 10, gstApplied: true, gstRate: 5, foodGst: 5, packagingGst: 1 },
    { restaurantId: 'b', subtotal: 100, packagingFee: 10, gstApplied: false, gstRate: 0, foodGst: 0, packagingGst: 0 },
  ],
};

test('refund, restaurant billing and older orders use the right share', () => {
  const back = (id) => policy.computeDroppedRestaurantRefundAmount({ pricing: mixed }, id);
  assert.deepEqual([back('a').amount, back('a').taxShare, back('b').amount, back('b').taxShare], [116, 6, 110, 0]);
  assert.deepEqual([gst.restaurantGst(mixed, 'a'), gst.restaurantGst(mixed, 'b')], [6, 0]);
  assert.equal(gst.restaurantGst({ tax: 12, deliveryGst: 2 }, 'x'), 10); // older single-restaurant order
  const old = { tax: 10, restaurantGroups: [{ restaurantId: 'a', subtotal: 300 }, { restaurantId: 'b', subtotal: 100 }] };
  assert.deepEqual([gst.restaurantGst(old, 'a'), gst.restaurantGst(old, 'b')], [7.5, 2.5]);
});

test('invoice: GST on the charges is not shown as GST on the food', () => {
  const order = {
    order_id: '1', orderStatus: 'delivered', restaurantId: 'b', items: [{ name: 'Tea', price: 100, quantity: 1, restaurantId: 'b' }],
    deliveryAddress: {}, payment: {}, pricing: { subtotal: 100, deliveryFee: 40, platformFee: 5, tax: 8, feeGst: 8, total: 153 },
  };
  const ctx = { kind: 'food', symbol: 'Rs ', company: {}, vendors: new Map([['b', { name: 'B' }]]), itemRate: () => 0 };
  const customer = invoice.buildOrderInvoiceModel(order, ctx);
  assert.equal(customer.tables[0].rows[0][6], '-');
  assert.match(JSON.stringify(customer.totals), /CGST/); // the platform's own GST is still on the customer's bill
  const own = invoice.buildOrderInvoiceModel(order, { ...ctx, party: { id: 'b', packaging: 0, gst: 0, discount: 0, earnings: [] } });
  assert.doesNotMatch(JSON.stringify(own.totals), /GST/);
  assert.equal(own.grand[1], 100);
});

test('bill and order: no GST number, then the restaurant adds it', { skip }, async () => {
  const SHOP = [79, 29];
  const restaurant = async (name, more = {}) => (await M.Restaurant.collection.insertOne({
    restaurantName: name, status: 'approved', isAcceptingOrders: true, packagingFee: 20, location: { type: 'Point', coordinates: SHOP, latitude: SHOP[1], longitude: SHOP[0] }, ...more,
  })).insertedId;
  const dish = async (restaurantId, price) => (await M.Item.collection.insertOne({ name: `D${price}`, price, restaurantId, approvalStatus: 'approved', isAvailable: true })).insertedId;
  const [no, yes] = [await restaurant('No'), await restaurant('Yes', { gstNumber: GSTIN })];
  const [d1, d2] = [await dish(no, 200), await dish(yes, 300)];
  await M.Fees.create({ isActive: true, deliveryFee: 50, platformFee: 10, gstRate: 5, deliveryGstRate: 18, platformFeeGstRate: 18, packagingGstRate: 5 });
  const line = (id, r, price) => ({ itemId: String(id), name: 'D', price, quantity: 1, restaurantId: String(r), isVeg: true });
  const at = { location: { type: 'Point', coordinates: SHOP } };
  const bill = async (items) => (await pricing.calculateOrderPricing(String(new mongoose.Types.ObjectId()), { items, deliveryAddress: at })).pricing;

  const without = await bill([line(d1, no, 200)]);
  assert.deepEqual([without.foodTax, without.packagingGst, without.deliveryGst, without.platformFeeGst, without.tax], [0, 0, 9, 2, 11]);
  assert.equal(without.total, 200 + 20 + 50 + 10 + 11);
  const withGst = await bill([line(d2, yes, 300)]);
  assert.deepEqual([withGst.foodTax, withGst.packagingGst, withGst.tax, withGst.total], [15, 1, 27, 407]);

  const both = await bill([line(d1, no, 200), line(d2, yes, 300)]);
  assert.deepEqual([both.foodTax, both.packagingGst], [15, 1]);
  assert.deepEqual(both.restaurantGroups.map((g) => [g.gstApplied, g.foodGst]), [[false, 0], [true, 15]]);
  assert.equal(JSON.stringify(both).includes(GSTIN), false);

  const userId = new mongoose.Types.ObjectId();
  await M.Wallet.create({ userId, balance: 10000 });
  const place = async () => {
    await orders.createOrder(String(userId), { items: [line(d1, no, 200)], restaurantId: String(no), paymentMethod: 'wallet', pricing: {}, address: { ...at, street: 'S', city: 'C', state: 'U', zipCode: '1', name: 'N', phone: '9999999999' } });
    return M.Order.findOne({}).sort({ createdAt: -1 }).lean();
  };
  const first = await place();
  assert.deepEqual([first.pricing.foodTax, first.pricing.total, first.restaurantSettlement[0].restaurantPayout], [0, 291, 220]);

  const saved = await verification.saveDocument('restaurant', String(no), 'gst', { number: GSTIN, url: 'https://x.in/gst.jpg' });
  assert.equal(saved.items.find((i) => i.key === 'gst').number, GSTIN);
  assert.equal((await M.Restaurant.findById(no).lean()).gstRegistered, true);
  const second = await place();
  assert.deepEqual([second.pricing.foodTax, second.pricing.packagingGst, second.pricing.total, second.restaurantSettlement[0].restaurantPayout], [10, 1, 302, 220]);

  await M.Order.updateMany({}, { $set: { orderStatus: 'delivered' } });
  assert.equal((await billing.getRestaurantBuddyBilling(String(no), { period: 'all' })).customerPayments.gstCollected, 11); // only the second order
  const { buildRestaurantInvoicePdf, buildFoodInvoicePdf } = await import('../src/modules/quick-commerce/services/quickInvoice.service.js');
  assert.ok((await buildRestaurantInvoicePdf(first._id, no)).pdf && (await buildFoodInvoicePdf({ _id: first._id }, userId)).pdf);
});
