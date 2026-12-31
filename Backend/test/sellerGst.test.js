/** Product GST only for sellers with a GST number. DB part: TEST_MONGODB_URI=mongodb://.../x_test */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

const GSTIN = '05ABCDE1234F1Z5';
let mongoose; let gst; let returns; let billing;
const M = {};
before(async () => {
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri || 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  gst = await import('../src/utils/feeGst.js');
  returns = await import('../src/modules/quick-commerce/utils/returnRefundCalculation.helpers.js');
  if (skip) return;
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  billing = await import('../src/modules/quick-commerce/admin/services/billing.service.js');
  ({ Seller: M.Seller } = await import('../src/modules/quick-commerce/seller/models/seller.model.js'));
  ({ SellerOrder: M.SellerOrder } = await import('../src/modules/quick-commerce/seller/models/sellerOrder.model.js'));
  ({ QuickCategory: M.Category } = await import('../src/modules/quick-commerce/models/category.model.js'));
  ({ QuickProduct: M.Product } = await import('../src/modules/quick-commerce/models/product.model.js'));
  ({ QuickOrder: M.Order } = await import('../src/modules/quick-commerce/models/order.model.js'));
  ({ QuickFeeSettings: M.Fees } = await import('../src/modules/quick-commerce/admin/models/feeSettings.model.js'));
  ({ QuickZone: M.Zone } = await import('../src/modules/quick-commerce/models/quick_zone.model.js'));
  ({ FoodUser: M.User } = await import('../src/core/users/user.model.js'));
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

test('a return gives back only the GST of the returned items', () => {
  const item = (itemId, sourceId, price, quantity, gstRate) => ({ itemId, sourceId, name: itemId, price, quantity, ...(gstRate === undefined ? {} : { gstRate }) });
  const order = (items, itemGst) => ({ items, pricing: { subtotal: 1000, tax: itemGst + 10, feeGst: 10, total: 1000 + itemGst + 10 } });
  const back = (o, quickItems, itemId, quantity) => returns.buildReturnItemsWithRefundCalculation({ order: o, quickItems, requestedItems: [{ itemId, quantity }] });

  const [a, b] = [item('a', 's1', 200, 2, 12), item('b', 's2', 600, 1, 0)]; // 48 GST on a, none on b
  const o = order([a, b], 48);
  assert.deepEqual([back(o, [a], 'a', 2), back(o, [a], 'a', 1), back(o, [b], 'b', 1)].map((r) => [r.pricing.taxShare, r.returnRefundAmount]), [[48, 448], [24, 224], [0, 600]]);
  const old = [item('a', 's1', 200, 2), item('b', 's1', 600, 1)]; // an order from before: by price, as always
  assert.equal(back(order(old, 50), old, 'a', 2).pricing.taxShare, 20);
});

test('seller share: saved parts first, older orders by their items', () => {
  const saved = { sellerGst: [{ sellerId: 's1', itemGst: 48, packagingGst: 2 }, { sellerId: 's2', itemGst: 0, packagingGst: 0 }] };
  assert.deepEqual([gst.sellerGst(saved, 's1', 400), gst.sellerGst(saved, 's2', 600)], [50, 0]);
  assert.equal(gst.sellerGst({ subtotal: 400, tax: 60, feeGst: 20, packagingGst: 4 }, 's1', 100), 11);
  assert.deepEqual(gst.roundParts([0.4, 0.4, 0.4]).reduce((x, y) => x + y), 1);
});

test('cart, order, invoice and billing: no GST number, then the seller adds it', { skip }, async () => {
  const POINT = { type: 'Point', coordinates: [79, 29], latitude: 29, longitude: 79 };
  const seller = async (shopName, gstNumber) => (await M.Seller.collection.insertOne({ shopName, name: shopName, phone: shopName, approvalStatus: 'approved', isActive: true, location: POINT, documents: { gstNumber }, shopInfo: {} })).insertedId;
  const [no, yes, wrong] = [await seller('No', ''), await seller('Yes', GSTIN), await seller('Wrong', GSTIN.slice(0, 14))];
  const headerId = (await M.Category.collection.insertOne({ name: 'Grocery', slug: 'g', type: 'header', gst: 12, status: 'active', isActive: true })).insertedId;
  const product = async (sellerId, price) => (await M.Product.collection.insertOne({ name: `P${price}`, slug: `p${price}`, price, salePrice: price, stock: 50, packingFee: 10, sellerId, headerId, categoryId: headerId, approvalStatus: 'approved', status: 'active', isActive: true })).insertedId;
  const [p1, p2, p3] = [await product(no, 200), await product(yes, 300), await product(wrong, 100)];
  await M.Fees.create({ isActive: true, platformFee: 10, deliveryFeeRanges: [{ min: 0, max: 50, fee: 50 }], deliveryGstRate: 10, platformFeeGstRate: 10, packagingGstRate: 10, handlingFeeGstRate: 10 });
  const line = (productId, sellerId, price) => ({ productId, sellerId, price, quantity: 1, packingFee: 10 });
  const bill = async (items, discount = 0) => (await billing.calculateQuickPricing({
    items, products: await M.Product.find({ _id: { $in: items.map((i) => i.productId) } }).lean(), discount,
    subtotal: items.reduce((s, i) => s + i.price, 0), packagingFee: items.length * 10, sellerCount: items.length,
  }));

  const pick = (p) => [p.itemGst, p.packagingGst, p.deliveryGst, p.platformFeeGst, p.gst, p.total];
  assert.deepEqual(pick((await bill([line(p1, no, 200)])).pricing), [0, 0, 5, 1, 6, 276]);
  assert.deepEqual(pick((await bill([line(p2, yes, 300)])).pricing), [36, 1, 5, 1, 43, 413]);
  assert.equal((await bill([line(p3, wrong, 100)])).pricing.itemGst, 0);
  const both = await bill([line(p1, no, 200), line(p2, yes, 300)], 50); // coupon 10%
  assert.deepEqual([both.lineGstRates, both.pricing.itemGst, both.pricing.packagingGst], [[0, 12], 32, 1]);
  assert.deepEqual(both.pricing.sellerGst.map((s) => [s.gstApplied, s.itemGst]), [[false, 0], [true, 32]]);

  // A store of a two-store order drops out: only its own GST goes back.
  const flows = await import('../src/modules/quick-commerce/services/quickOrderFlows.service.js');
  const parent = () => ({
    orderId: 'Q', orderStatus: 'placed', userId: null, payment: { method: 'cash', status: 'cod_pending', amountDue: 600 }, partialRefunds: [], markModified() {},
    pickups: [no, yes].map((id) => ({ restaurantId: id, status: 'pending' })),
    items: [{ sourceId: String(no), itemId: String(p1), price: 200, quantity: 1 }, { sourceId: String(yes), itemId: String(p2), price: 300, quantity: 1 }],
    pricing: { ...both.pricing, discount: 0, tax: both.pricing.gst, total: 600 },
  });
  for (const [id, amount] of [[no, 210], [yes, 343]]) {
    const o = parent();
    await flows.dropSellerFromQuickOrder(o, String(id), { pricing: { packingFee: 10 } });
    assert.equal(o.partialRefunds[0].amount, amount);
  }

  // A real order through the checkout API, before and after the seller adds the number.
  const box = [[28.5, 78.5], [28.5, 79.5], [29.5, 79.5], [29.5, 78.5]];
  await M.Zone.create({ name: 'Z', coordinates: box.map(([latitude, longitude]) => ({ latitude, longitude })) });
  const user = await M.User.create({ name: 'U', phone: '9999999999' });
  await M.Wallet.create({ userId: user._id, balance: 10000 });
  const { placeOrder } = await import('../src/modules/quick-commerce/controllers/order.controller.js');
  const preview = await import('../src/modules/quick-commerce/services/checkoutPreview.service.js');
  const { QuickCart } = await import('../src/modules/quick-commerce/models/cart.model.js');
  const fillCart = () => QuickCart.collection.insertOne({ userId: user._id, sessionId: `user:${user._id}`, items: [{ productId: p1, quantity: 1, unitPrice: 200 }] });
  await fillCart();
  const shown = () => preview.buildQuickCheckoutPreview({ idQuery: { userId: user._id }, latitude: 29, longitude: 79 });
  const place = async () => {
    const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await placeOrder({
      user: { userId: String(user._id), role: 'USER' }, headers: {}, query: {}, params: {}, get: () => '',
      body: {
        items: [{ productId: String(p1), quantity: 1 }], paymentMode: 'WALLET', useWallet: true,
        address: { name: 'U', phone: '9999999999', address: 'S', street: 'S', city: 'C', state: 'U', location: { lat: 29, lng: 79 } },
      },
    }, res);
    assert.ok(res.code < 300, JSON.stringify(res.body));
    return M.Order.findOne({}).sort({ createdAt: -1 }).lean();
  };
  assert.deepEqual([(await shown()).itemGst, (await shown()).gst], [0, 6]);
  const first = await place();
  assert.deepEqual([first.items[0].gstRate, first.pricing.itemGst, first.pricing.tax, first.pricing.total], [0, 0, 6, 276]);

  const verification = await import('../src/core/verification/verification.service.js');
  await verification.saveDocument('seller', String(no), 'gst', { number: GSTIN });
  await verification.saveDocument('seller', String(wrong), 'gst', { number: GSTIN }); // a wrong number on file can be corrected
  await assert.rejects(verification.saveDocument('seller', String(yes), 'gst', { number: GSTIN }), /already uploaded/);
  assert.equal((await M.Seller.findById(no).lean()).documents.gstRegistered, true);
  await QuickCart.collection.deleteMany({});
  await fillCart();
  assert.equal((await shown()).itemGst, 24);
  await QuickCart.collection.deleteMany({});
  const second = await place();
  assert.deepEqual([second.items[0].gstRate, second.pricing.itemGst, second.pricing.packagingGst, second.pricing.total], [12, 24, 1, 301]);

  // Sellers get their part once a rider accepts; here both orders are simply delivered.
  await M.Order.updateMany({}, { $set: { orderStatus: 'delivered', 'dispatch.status': 'accepted', 'dispatch.deliveryPartnerId': new mongoose.Types.ObjectId() } });
  await M.SellerOrder.collection.insertMany([first, second].map((o) => ({
    sellerId: no, parentOrderId: o._id, orderId: o.orderId, status: 'delivered', createdAt: new Date(),
    pricing: { subtotal: 200, total: 200, commission: 0, packingFee: 10, productEarnings: 200, receivable: 210 },
  })));
  const { getSellerBuddyBilling } = await import('../src/modules/common/statement/buddyBilling.service.js');
  assert.equal((await getSellerBuddyBilling(String(no), { period: 'all' })).customerPayments.gstCollected, 25);
  const invoices = await import('../src/modules/quick-commerce/services/quickInvoice.service.js');
  for (const { _id } of [first, second]) {
    const o = await M.Order.findById(_id).lean();
    assert.ok(await invoices.buildQuickInvoicePdf(o));
    assert.ok((await invoices.buildSellerInvoicePdf(String(o._id), no))?.pdf);
  }
});
