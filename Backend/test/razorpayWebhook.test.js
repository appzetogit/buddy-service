/**
 * Razorpay webhook: what a captured / failed payment does to every module, and that nothing is credited twice.
 * Needs a throwaway MongoDB replica set (transactions): TEST_MONGODB_URI=mongodb://.../x_test node --test test/razorpayWebhook.test.js
 */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

const KEY_SECRET = 'test_key_secret';
const HOOK_SECRET = 'test_hook_secret';
const rzOrders = new Map(); // what "Razorpay" knows
const rzPayments = new Map();

let mongoose;
let db;
let handleRazorpayWebhook;
let M = {};

const oid = () => new mongoose.Types.ObjectId();
let seq = 0;
const ids = () => { seq += 1; return { orderId: `order_T${seq}`, paymentId: `pay_T${seq}` }; };

const register = ({ orderId, paymentId, amount, notes = {} }) => {
  rzOrders.set(orderId, { id: orderId, amount: amount * 100, currency: 'INR', notes });
  rzPayments.set(paymentId, { id: paymentId, order_id: orderId, status: 'captured', amount: amount * 100 });
};

/** Deliver an event exactly as Razorpay would: signed raw body. */
const deliver = async (event, payload, secret = HOOK_SECRET) => {
  const body = { event, payload };
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const out = { status: 200 };
  const res = { status(code) { out.status = code; return res; }, json: () => res, send: () => res };
  await handleRazorpayWebhook({ headers: { 'x-razorpay-signature': signature }, rawBody, body }, res);
  return out.status;
};
const captured = ({ orderId, paymentId, amount }) =>
  deliver('payment.captured', { payment: { entity: { id: paymentId, order_id: orderId, amount: amount * 100, status: 'captured' } } });

const foodWallet = async (userId) => (await M.FoodUserWallet.findOne({ userId }).lean())?.balance || 0;
const taxiWallet = async (userId) => (await M.UserWallet.findOne({ userId }).lean())?.balance || 0;

const foodSession = (over = {}) => {
  const { orderId, paymentId } = ids();
  const amount = over.amountDue || 250;
  register({ orderId, paymentId, amount });
  return M.FoodCheckoutSession.create({
    userId: oid(), orderPayload: { items: [] }, pricing: { total: amount }, amountDue: amount,
    razorpay: { orderId, amountPaise: amount * 100 }, expiresAt: new Date(Date.now() + 60_000), ...over,
  }).then((session) => ({ session, orderId, paymentId, amount }));
};
const foodOrderRow = (orderId, payment) => M.FoodOrder.collection.insertOne({
  order_id: `T-${orderId}`, userId: oid(), restaurantId: oid(), items: [], pricing: { subtotal: 1, total: 250 },
  orderStatus: 'created', payment: { razorpay: { orderId }, ...payment }, createdAt: new Date(), updatedAt: new Date(),
});
const ride = async (over = {}) => {
  const userId = oid();
  const driverId = oid();
  await M.Driver.collection.insertOne({ _id: driverId, name: 'D', phone: '9000000000', wallet: { balance: 0 } });
  const row = await M.Ride.create({
    userId, driverId, fare: 100, paymentMethod: 'cash', status: 'accepted',
    pickupLocation: { type: 'Point', coordinates: [78, 30] }, dropLocation: { type: 'Point', coordinates: [78.1, 30.1] }, ...over,
  });
  return { userId, driverId, row };
};

before(async () => {
  if (skip) return;
  process.chdir(os.tmpdir()); // no .env here: never the real keys, database or WhatsApp account
  Object.assign(process.env, {
    NODE_ENV: 'test', MONGODB_URI: uri, REDIS_ENABLED: 'false', JWT_SECRET: 'x', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x',
    RAZORPAY_ENVIRONMENT: 'test', RAZORPAY_TEST_API_KEY: 'rzp_test_x', RAZORPAY_TEST_SECRET_KEY: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: HOOK_SECRET,
  });
  const lookup = (path) => {
    const [, kind, id] = path.match(/(orders|payments)\/([^/?]+)$/) || [];
    return (kind === 'orders' ? rzOrders : rzPayments).get(id);
  };
  globalThis.fetch = async (url) => {
    const hit = lookup(String(url));
    return { ok: Boolean(hit), status: hit ? 200 : 400, json: async () => hit || { error: { description: 'id does not exist' } } };
  };
  const sdk = (await import('razorpay/dist/api.js')).default;
  sdk.prototype.get = async ({ url }) => {
    const hit = lookup(url);
    if (!hit) throw Object.assign(new Error('bad'), { statusCode: 400 });
    return hit;
  };

  mongoose = (await import('mongoose')).default;
  ({ handleRazorpayWebhook } = await import('../src/core/payments/controllers/razorpayWebhook.controller.js'));
  const load = async (path, name) => { M[name] = (await import(`../src/${path}`))[name]; };
  await load('modules/food/orders/models/foodCheckoutSession.model.js', 'FoodCheckoutSession');
  await load('modules/food/orders/models/order.model.js', 'FoodOrder');
  await load('modules/food/user/models/userWallet.model.js', 'FoodUserWallet');
  await load('modules/quick-commerce/models/quickCheckoutSession.model.js', 'QuickCheckoutSession');
  await load('modules/quick-commerce/models/quickOrder.model.js', 'QuickOrder');
  await load('modules/taxi/user/models/UserWallet.js', 'UserWallet');
  await load('modules/taxi/user/models/Ride.js', 'Ride');
  await load('modules/taxi/user/models/CodCheckout.js', 'CodCheckout');
  await load('modules/taxi/driver/models/Driver.js', 'Driver');
  await load('modules/taxi/driver/models/WalletTransaction.js', 'WalletTransaction');
  await load('modules/common/models/onboardingPaymentLog.model.js', 'OnboardingPaymentLog');
  await load('core/membership/membership.model.js', 'UserMembership');
  mongoose.set('autoIndex', false);
  await mongoose.connect(uri);
  db = mongoose.connection.db;
  await db.dropDatabase();
  // Transactions cannot create collections on older servers.
  await Promise.all([M.FoodUserWallet, M.UserWallet, M.Ride, M.WalletTransaction].map((model) => model.createCollection()));
});

after(async () => {
  if (skip) return;
  await db.dropDatabase();
  await mongoose.disconnect();
  setTimeout(() => process.exit(), 200).unref(); // module-level timers of the app
});

test('bad signature is refused; an unknown payment is acknowledged', { skip }, async () => {
  assert.equal(await deliver('payment.captured', {}, 'wrong'), 400);
  assert.equal(await captured({ ...ids(), amount: 10 }), 200);
});

test('food: a failed attempt keeps the checkout payable for the retry', { skip }, async () => {
  const { session, orderId } = await foodSession();
  assert.equal(await deliver('payment.failed', { payment: { entity: { id: 'pay_f', order_id: orderId, error_description: 'declined' } } }), 200);
  const fresh = await M.FoodCheckoutSession.findById(session._id);
  assert.equal(fresh.status, 'pending_payment');
  assert.equal(fresh.failureReason, 'declined');
});

test('food: paid but no order possible -> wallet, once, even when delivered 3 times together', { skip }, async () => {
  for (const over of [{}, { status: 'cancelled' }, { status: 'expired' }, { expiresAt: new Date(0) }]) {
    const p = await foodSession(over);
    await Promise.all([captured(p), captured(p), captured(p)]);
    assert.equal(await captured(p), 200);
    assert.equal(await foodWallet(p.session.userId), 250, JSON.stringify(over));
    const fresh = await M.FoodCheckoutSession.findById(p.session._id);
    assert.equal(fresh.status, 'failed');
    assert.ok(fresh.refundedAt);
  }
});

test('food: order row was saved before a later step failed -> kept, not refunded', { skip }, async () => {
  const p = await foodSession();
  await foodOrderRow(p.orderId, { method: 'razorpay', status: 'paid' });
  assert.equal(await captured(p), 200);
  assert.equal((await M.FoodCheckoutSession.findById(p.session._id)).status, 'completed');
  assert.equal(await foodWallet(p.session.userId), 0);
});

test('food: a claim being worked on is retried later; a crashed one is refunded', { skip }, async () => {
  const p = await foodSession({ status: 'finalizing' });
  assert.equal(await captured(p), 500);
  await M.FoodCheckoutSession.collection.updateOne({ _id: p.session._id }, { $set: { updatedAt: new Date(Date.now() - 10 * 60_000) } });
  assert.equal(await captured(p), 200);
  assert.equal(await foodWallet(p.session.userId), 250);
});

test('food: a COD order whose advance was paid online stays cod_pending', { skip }, async () => {
  const p = { ...ids(), amount: 50 };
  register(p);
  await foodOrderRow(p.orderId, { method: 'cash', status: 'cod_pending' });
  assert.equal(await captured(p), 200);
  await deliver('payment.failed', { payment: { entity: { id: 'pay_old', order_id: p.orderId } } });
  assert.equal((await M.FoodOrder.collection.findOne({ 'payment.razorpay.orderId': p.orderId })).payment.status, 'cod_pending');
});

test('quick: closed checkout and impossible order are refunded once; a saved order is kept', { skip }, async () => {
  const make = async (over = {}) => {
    const p = { ...ids(), amount: 90 };
    register(p);
    const session = await M.QuickCheckoutSession.create({
      userId: oid(), requestBody: { items: [] }, amountDue: 90, razorpay: { orderId: p.orderId, amountPaise: 9000 },
      expiresAt: new Date(Date.now() + 60_000), ...over,
    });
    return { ...p, session };
  };
  for (const over of [{}, { status: 'cancelled' }]) {
    const p = await make(over);
    await Promise.all([captured(p), captured(p)]);
    assert.equal(await captured(p), 200);
    assert.equal(await foodWallet(p.session.userId), 90);
  }
  const kept = await make();
  await M.QuickOrder.collection.insertOne({ orderId: `Q-${kept.orderId}`, items: [], pricing: {}, payment: { method: 'razorpay', status: 'paid', razorpay: { orderId: kept.orderId } } });
  assert.equal(await captured(kept), 200);
  assert.equal((await M.QuickCheckoutSession.findById(kept.session._id)).status, 'completed');
  assert.equal(await foodWallet(kept.session.userId), 0);
});

test('wallet top-ups (food, taxi) credit once', { skip }, async () => {
  for (const [notes, balance] of [[{ purpose: 'wallet_topup' }, foodWallet], [{ source: 'taxi_wallet_topup' }, taxiWallet]]) {
    const userId = oid();
    const p = { ...ids(), amount: 500 };
    register({ ...p, notes: { ...notes, userId: String(userId) } });
    await Promise.all([captured(p), captured(p)]);
    assert.equal(await captured(p), 200);
    assert.equal(await balance(userId), 500);
  }
});

test('membership is activated; onboarding fee is remembered as paid', { skip }, async () => {
  const userId = oid();
  const p = { ...ids(), amount: 99 };
  register({ ...p, notes: { purpose: 'membership', userId: String(userId) } });
  await M.UserMembership.create({ userId, planId: oid(), plan: { name: 'P', price: 99, durationDays: 30 }, payment: { amount: 99, razorpayOrderId: p.orderId } });
  assert.equal(await captured(p), 200);
  assert.equal((await M.UserMembership.findOne({ userId })).status, 'active');

  const fee = { ...ids(), amount: 199 };
  await M.OnboardingPaymentLog.create({ razorpayOrderId: fee.orderId, role: 'SELLER', amount: 199, userDetails: { name: 'S', phone: '9000000001' } });
  assert.equal(await captured(fee), 200);
  const log = await M.OnboardingPaymentLog.findOne({ razorpayOrderId: fee.orderId });
  assert.deepEqual([log.status, log.razorpayPaymentId], ['success', fee.paymentId]);
});

test('taxi fare: ride paid and driver credited once', { skip }, async () => {
  const { userId, driverId, row } = await ride();
  const p = { ...ids(), amount: 100 };
  register({ ...p, notes: { source: 'rider_fare_online', rideId: String(row._id), userId: String(userId), walletAmount: '0' } });
  await Promise.all([captured(p), captured(p)]);
  assert.equal(await captured(p), 200);
  assert.equal((await M.Ride.findById(row._id)).driverPaymentCollection.status, 'paid');
  assert.equal(await M.WalletTransaction.countDocuments({ driverId }), 1);
  assert.equal(await taxiWallet(userId), 0);
});

test('taxi fare: cancelled ride -> money back to the rider once', { skip }, async () => {
  const { userId, driverId, row } = await ride({ status: 'cancelled' });
  const p = { ...ids(), amount: 100 };
  register({ ...p, notes: { source: 'rider_fare_online', rideId: String(row._id), userId: String(userId), walletAmount: '0' } });
  await Promise.all([captured(p), captured(p)]);
  assert.equal(await captured(p), 200);
  assert.equal(await taxiWallet(userId), 100);
  assert.equal(await M.WalletTransaction.countDocuments({ driverId }), 0);
});

test('taxi completion with tip: settled once with the rating from the order', { skip }, async () => {
  const { userId, driverId, row } = await ride({ status: 'completed' });
  const p = { ...ids(), amount: 120 };
  register({ ...p, notes: { source: 'ride_completion', rideId: String(row._id), userId: String(userId), walletAmount: '0', tipAmount: '20', rating: '4' } });
  await Promise.all([captured(p), captured(p)]);
  assert.equal(await captured(p), 200);
  const fresh = await M.Ride.findById(row._id);
  assert.deepEqual([fresh.feedback.rating, fresh.feedback.tipAmount, fresh.driverPaymentCollection.status], [4, 20, 'paid']);
  assert.equal(await M.WalletTransaction.countDocuments({ driverId }), 1);
});

test('taxi COD advance: booking that fails or came late returns the advance once', { skip }, async () => {
  for (const over of [{}, { expiresAt: new Date(0) }]) {
    const userId = oid();
    const p = { ...ids(), amount: 40 };
    const checkout = await M.CodCheckout.create({
      userId, payload: {}, percent: 20, advanceAmount: 40, onlineAmount: 40, razorpayOrderId: p.orderId, expiresAt: new Date(Date.now() + 60_000), ...over,
    });
    register({ ...p, notes: { source: 'ride_cod_advance', checkoutId: String(checkout._id), userId: String(userId) } });
    await captured(p);
    await captured(p);
    assert.equal(await captured(p), 200);
    assert.equal(await taxiWallet(userId), 40);
  }
});

test('taxi driver QR: payment_link.paid marks the ride paid', { skip }, async () => {
  const { row } = await ride({ driverPaymentCollection: { provider: 'razorpay', providerId: 'plink_1', status: 'issued', amount: 100 } });
  const event = { payment_link: { entity: { id: 'plink_1', status: 'paid' } }, payment: { entity: { id: 'pay_link' } } };
  assert.equal(await deliver('payment_link.paid', event), 200);
  const { driverPaymentCollection: paid } = await M.Ride.findById(row._id);
  assert.deepEqual([paid.status, paid.providerPaymentId], ['paid', 'pay_link']);
});
