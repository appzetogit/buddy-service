import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Seller } from '../src/modules/quick-commerce/seller/models/seller.model.js';
import { SellerOrder } from '../src/modules/quick-commerce/seller/models/sellerOrder.model.js';
import { SellerProduct } from '../src/modules/quick-commerce/seller/models/sellerProduct.model.js';
import { SellerTransaction } from '../src/modules/quick-commerce/seller/models/sellerTransaction.model.js';
import { AccountDeletion } from '../src/modules/food/admin/models/accountDeletion.model.js';
import { deleteAdminSeller, getAdminSellerRequests } from '../src/modules/quick-commerce/controllers/admin.controller.js';
import { authMiddleware } from '../src/core/auth/auth.middleware.js';
import { signAccessToken } from '../src/core/auth/token.util.js';

// Writes data: runs only against an explicit throwaway database, never the one in .env.
const uri = process.env.TEST_MONGODB_URI;
const opts = { skip: uri ? false : 'set TEST_MONGODB_URI to run' };

const call = (fn, req) => new Promise((resolve, reject) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(body) { resolve({ code: this.statusCode, body }); }, set() { return this; }, setHeader() {} };
  Promise.resolve(fn({ query: {}, params: {}, body: {}, headers: {}, ...req }, res, () => resolve({ code: 200, next: true }))).catch(reject);
});
const seller = (o) => Seller.create({ name: 'Owner', approved: true, approvalStatus: 'approved', onboardingSubmitted: true, isActive: true, ...o });
const product = (s) => SellerProduct.collection.insertOne({ sellerId: s._id, name: 'Soap', slug: `soap-${s._id}`, status: 'active', isActive: true });
const order = (s, status) => SellerOrder.collection.insertOne({ sellerId: s._id, orderId: `QC${s._id}${status}`, status, pricing: { total: 100, receivable: 90 }, createdAt: new Date() });

before(async () => {
  if (!uri) return;
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Seller.init();
});
after(async () => { if (uri) await mongoose.disconnect(); });

test('admin deletes a main store: outlets go too, history stays, phone is free again', opts, async () => {
  const main = await seller({ shopName: 'Main Mart', phone: '9876500001', email: 'main@example.com' });
  const outlet = await seller({ shopName: 'Main Mart 2', phone: '9876500001', parentSellerId: main._id });
  const other = await seller({ shopName: 'Other', phone: '9876500002', email: 'other@example.com' });
  for (const s of [main, outlet, other]) await product(s);
  await order(main, 'delivered');
  await SellerTransaction.collection.insertOne({ sellerId: main._id, type: 'Withdrawal', amount: -40, status: 'Pending' });

  const running = await order(outlet, 'pending');
  const refused = await call(deleteAdminSeller, { params: { id: String(main._id) } });
  assert.equal(refused.code, 409);
  assert.match(refused.body.message, /running order/);
  assert.equal(await Seller.countDocuments({ accountStatus: 'deleted' }), 0, 'nothing is half deleted');
  await SellerOrder.collection.updateOne({ _id: running.insertedId }, { $set: { status: 'cancelled' } });

  const token = (s) => ({ headers: { authorization: `Bearer ${signAccessToken({ userId: String(s._id), role: 'SELLER' })}` } });
  assert.equal((await call(authMiddleware, token(other))).next, true);

  const ok = await call(deleteAdminSeller, { params: { id: String(main._id) } });
  assert.equal(ok.code, 200);
  assert.equal(ok.body.result.outletsDeleted, 1);

  const list = await call(getAdminSellerRequests, { query: { status: 'approved' } });
  assert.deepEqual((list.body.result?.items || []).map((s) => s.shopName), ['Other']);
  assert.equal(await SellerProduct.collection.countDocuments({ isActive: true }), 1, "only the other seller's product is live");
  assert.equal(await SellerOrder.collection.countDocuments({}), 2, 'orders are kept');

  const log = await AccountDeletion.findOne({ originalId: main._id }).lean();
  assert.equal(log.source, 'admin');
  assert.equal(log.phone, '9876500001');
  assert.equal(log.email, 'main@example.com');
  assert.equal(log.orderCount, 1);
  assert.equal(log.financialSnapshot.pendingWithdrawals, 40);
  assert.equal(log.financialSnapshot.walletBalance, 50, 'what the seller is still owed: 90 earned - 40 requested');

  assert.equal((await call(authMiddleware, token(main))).code, 401, 'signed out at once');
  assert.equal((await call(authMiddleware, token(outlet))).code, 401);

  const again = await seller({ shopName: 'Main Mart New', phone: '9876500001', email: 'main@example.com' });
  assert.equal(again.phoneLast10, '9876500001');
  assert.equal((await call(deleteAdminSeller, { params: { id: String(main._id) } })).code, 409, 'already deleted');
  assert.equal((await call(deleteAdminSeller, { params: { id: 'nope' } })).code, 404);
});

test('deleting one outlet leaves the main store running', opts, async () => {
  const main = await seller({ shopName: 'Big', phone: '9876500003', email: 'big@example.com' });
  const outlet = await seller({ shopName: 'Big 2', phone: '9876500003', parentSellerId: main._id });
  assert.equal((await call(deleteAdminSeller, { params: { id: String(outlet._id) } })).body.result.outletsDeleted, 0);
  assert.equal((await Seller.findById(main._id)).accountStatus, 'active');
});
