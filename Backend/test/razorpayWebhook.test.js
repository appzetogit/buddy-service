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
let updateRideLifecycle;
let driverApi;
let riderApi;
let settleCompletedRideWallet;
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
    userId, driverId, fare: 100, paymentMethod: 'cash', status: 'accepted', pricingSnapshot: { admin_commission_type_from_driver: 1, admin_commission_from_driver: 10 },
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
  globalThis.fetch = async (url, options = {}) => {
    if (options.method === 'POST' && String(url).endsWith('/v1/orders')) {
      const body = JSON.parse(options.body);
      const order = { id: ids().orderId, amount: body.amount, currency: 'INR', notes: body.notes };
      rzOrders.set(order.id, order);
      return { ok: true, status: 200, json: async () => order };
    }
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
  ({ updateRideLifecycle } = await import('../src/modules/taxi/services/rideService.js'));
  ({ settleCompletedRideWallet } = await import('../src/modules/taxi/driver/services/walletService.js'));
  riderApi = await import('../src/modules/taxi/user/controllers/rideController.js');
  driverApi = await import('../src/modules/taxi/delivery/taxiDelivery.controller.js');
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

/* ---- online rides: paid before completion; a ride already completed unpaid keeps the earning on hold ---- */

const credited = async (driverId) =>
  Math.round((await M.WalletTransaction.find({ driverId }).lean()).reduce((sum, t) => sum + t.amount, 0) * 100) / 100;
const finish = (row, driverId, extra = {}) => updateRideLifecycle({ rideId: row._id, driverId, nextStatus: 'completed', ...extra });
const unpaidRide = async (over = {}) => {
  const r = await ride({ paymentMethod: 'online', status: 'completed', liveStatus: 'completed', completedAt: new Date(), ...over });
  await settleCompletedRideWallet({ rideId: r.row._id });
  return { ...r, done: await M.Ride.findById(r.row._id) };
};
const payFare = async ({ userId, row, amount = 100 }) => {
  const p = { ...ids(), amount };
  register({ ...p, notes: { source: 'rider_fare_online', rideId: String(row._id), userId: String(userId), walletAmount: '0' } });
  await Promise.all([captured(p), captured(p)]);
  assert.equal(await captured(p), 200);
};
const payFromWallet = async ({ userId, row }) => {
  const res = { status: () => res, json: () => res };
  await riderApi.payRideFareWithWallet({ auth: { sub: String(userId) }, params: { rideId: String(row._id) }, body: {} }, res);
};
const atDrop = (over = {}) => ride({ paymentMethod: 'online', status: 'ongoing', liveStatus: 'arrived', ...over });
const asDriver = async (handler, driverId, row) => {
  const out = {};
  const res = { status(code) { out.status = code; return res; }, json(body) { out.body = body; return res; } };
  await handler({ user: { userId: String(driverId) }, params: { rideId: String(row._id) }, body: {} }, res);
  return out;
};

test('online ride completed unpaid: no earning, then exactly one when the fare is paid', { skip }, async () => {
  const r = await unpaidRide();
  assert.equal(r.done.status, 'completed');
  assert.ok(r.done.earningHeldAt);
  assert.equal(r.done.walletSettledAt, null);
  assert.equal(await credited(r.driverId), 0);
  await payFare(r);
  const paid = await M.Ride.findById(r.row._id);
  assert.ok(paid.walletSettledAt);
  assert.deepEqual([paid.driverEarnings, paid.commissionAmount], [90, 10]);
  assert.equal(await credited(r.driverId), paid.driverEarnings);
});

test('held earning is released by the pay-after-ride screen (with tip) and by the driver QR', { skip }, async () => {
  const a = await unpaidRide();
  const p = { ...ids(), amount: 110 };
  register({ ...p, notes: { source: 'ride_completion', rideId: String(a.row._id), userId: String(a.userId), walletAmount: '0', tipAmount: '10', rating: '5' } });
  await Promise.all([captured(p), captured(p)]);
  assert.equal(await captured(p), 200);
  assert.equal(await credited(a.driverId), a.done.driverEarnings + 10);

  const b = await unpaidRide({ driverPaymentCollection: { provider: 'razorpay', providerId: 'plink_2', status: 'issued', amount: 100 } });
  const event = { payment_link: { entity: { id: 'plink_2', status: 'paid' } }, payment: { entity: { id: 'pay_link2' } } };
  await deliver('payment_link.paid', event);
  await deliver('payment_link.paid', event);
  assert.equal(await credited(b.driverId), b.done.driverEarnings);
});

test('driver takes cash for an unpaid online ride: settles as cash; a later online payment goes back', { skip }, async () => {
  const r = await unpaidRide();
  const out = await asDriver(driverApi.cashCollectedController, r.driverId, r.row);
  assert.equal(out.status, 200, JSON.stringify(out.body));
  const done = await M.Ride.findById(r.row._id);
  assert.equal(done.paymentMethod, 'cash');
  assert.ok(done.walletSettledAt);
  assert.equal(await credited(r.driverId), -done.commissionAmount || 0);
  await payFare(r);
  assert.equal(await taxiWallet(r.userId), 100);
  assert.equal(await credited(r.driverId), -done.commissionAmount || 0);
});

test('unchanged: paid before completion, cash ride, and an old ride already settled unpaid', { skip }, async () => {
  const early = await ride({ paymentMethod: 'online', status: 'ongoing', liveStatus: 'arrived' });
  await payFare(early);
  await finish(early.row, early.driverId);
  const e = await M.Ride.findById(early.row._id);
  assert.equal(await credited(early.driverId), e.driverEarnings);
  assert.equal(e.earningHeldAt, null);

  const cash = await ride({ status: 'ongoing', liveStatus: 'arrived' });
  await finish(cash.row, cash.driverId);
  const c = await M.Ride.findById(cash.row._id);
  assert.ok(c.walletSettledAt);
  assert.equal(await credited(cash.driverId), -c.commissionAmount || 0);

  const old = await ride({ paymentMethod: 'online', status: 'completed', liveStatus: 'completed', walletSettledAt: new Date() });
  await payFare(old);
  assert.equal(await credited(old.driverId), 0);
});

test('COD ride whose rest was not paid online yet: advance and rest reach the driver once', { skip }, async () => {
  const cod = { enabled: true, percent: 10, advanceAmount: 10, advanceOnlineAmount: 10, advanceStatus: 'paid', remainingAmount: 90 };
  const app = await unpaidRide({ cod });
  assert.equal(await credited(app.driverId), 0);
  await payFare({ ...app, amount: 90 });
  assert.equal(await credited(app.driverId), app.done.driverEarnings);

  const qr = await unpaidRide({ cod, driverPaymentCollection: { provider: 'razorpay', providerId: 'plink_3', status: 'issued', amount: 90 } });
  await deliver('payment_link.paid', { payment_link: { entity: { id: 'plink_3', status: 'paid' } }, payment: { entity: { id: 'pay_link3' } } });
  assert.equal(await credited(qr.driverId), qr.done.driverEarnings);
});

test('an unpaid online ride cannot be completed, and nothing changes', { skip }, async () => {
  const r = await atDrop();
  const out = await asDriver(driverApi.completeRideController, r.driverId, r.row);
  assert.deepEqual([out.status, out.body.code], [409, 'PAYMENT_PENDING']);
  assert.match(out.body.message, /₹100/);
  const same = await M.Ride.findById(r.row._id);
  assert.deepEqual([same.status, same.liveStatus, same.completedAt], ['ongoing', 'arrived', null]);

  const cod = await atDrop({ cod: { enabled: true, percent: 10, advanceAmount: 10, advanceStatus: 'paid', remainingAmount: 90 } });
  await assert.rejects(finish(cod.row, cod.driverId), /₹90/);
});

test('it completes once paid: online, on the QR, from the wallet, or in cash', { skip }, async () => {
  const online = await atDrop();
  await payFare(online);

  const qr = await atDrop({ driverPaymentCollection: { provider: 'razorpay', providerId: 'plink_4', status: 'issued', amount: 100 } });
  await deliver('payment_link.paid', { payment_link: { entity: { id: 'plink_4', status: 'paid' } }, payment: { entity: { id: 'pay_link4' } } });

  const wallet = await atDrop();
  await assert.rejects(payFromWallet(wallet), /Insufficient wallet balance/);
  await M.UserWallet.updateOne({ userId: wallet.userId }, { $set: { balance: 130 } });
  await payFromWallet(wallet);
  await assert.rejects(payFromWallet(wallet), /already paid/);
  assert.equal(await taxiWallet(wallet.userId), 30);

  for (const r of [online, qr, wallet]) {
    const out = await asDriver(driverApi.completeRideController, r.driverId, r.row);
    assert.equal(out.status, 200, JSON.stringify(out.body));
    assert.equal(await credited(r.driverId), 90);
  }

  const cash = await atDrop();
  await asDriver(driverApi.cashCollectedController, cash.driverId, cash.row);
  await finish(cash.row, cash.driverId);
  assert.equal(await credited(cash.driverId), -10);
});

test('outstation booked online: 25% advance books it, the rest is needed to complete, driver earns once', { skip }, async () => {
  const { Vehicle } = await import('../src/modules/taxi/admin/models/Vehicle.js');
  const { SetPrice } = await import('../src/modules/taxi/admin/models/SetPrice.js');
  const { User } = await import('../src/modules/taxi/user/models/User.js');
  const vehicleId = oid();
  await Vehicle.collection.insertOne({ _id: vehicleId, name: 'Cab', active: true, status: 1, transport_type: 'taxi' });
  await SetPrice.collection.insertOne({
    vehicle_type: vehicleId, transport_type: 'taxi', active: 1, status: 'active', payment_type: ['cash', 'online'], enable_outstation_ride: true,
    outstation_base_price: 240, outstation_price_per_distance: 10, outstation_min_km_per_day: 250, outstation_driver_allowance_per_day: 300,
    admin_commission_type_from_driver: 1, admin_commission_from_driver: 10,
  });
  const userId = oid();
  await User.collection.insertOne({ _id: userId, name: 'U', phone: '9000000009', isActive: true, addresses: [] });
  const call = async (handler, body) => {
    const out = {};
    const res = { status(code) { out.status = code; return res; }, json(b) { out.body = b; return res; } };
    await handler({ auth: { sub: String(userId), role: 'user' }, params: {}, body }, res);
    return out.body.data;
  };
  const soon = (days) => new Date(Date.now() + days * 86400000).toISOString();
  const booking = {
    pickup: [75.85, 22.71], drop: [76.4, 22.9], fare: 1, paymentMethod: 'online', serviceType: 'intercity', transport_type: 'intercity',
    vehicleTypeId: String(vehicleId), scheduledAt: soon(5), intercity: { tripType: 'Round Trip', returnDate: soon(6) },
  };
  await assert.rejects(call(riderApi.createRide, { ...booking, intercity: { tripType: 'Round Trip' } }), /return date/);

  const { getIntercityPackageCatalog } = await import('../src/modules/taxi/user/controllers/userController.js');
  await Vehicle.collection.insertMany([{ name: 'Off', active: false, transport_type: 'taxi' }, { name: 'No rate', active: true, transport_type: 'taxi' }]);
  let catalog;
  await getIntercityPackageCatalog({}, { json: (body) => { catalog = body.results; } });
  assert.deepEqual(catalog.map((entry) => entry.vehicles.map((v) => [v.vehicleTypeId, v.basePrice])), [[[String(vehicleId), 240]]]);

  const quote = await call(riderApi.getOutstationQuote, booking);
  assert.equal(quote.fare, 240 + 500 * 10 + 600); // 2 days x 250 km, not the client's Rs 1
  const { updateCashLimits } = await import('../src/modules/food/delivery/services/riderCash.service.js');
  const { updateCodSettings } = await import('../src/modules/common/cod/cod.service.js');
  await updateCodSettings({ taxi: { enabled: true, advancePercent: 10 } });
  assert.equal((await call(riderApi.getOutstationQuote, booking)).cashAllowed, true);
  await updateCashLimits({ deliveryCashLimit: 1000, deliveryWithdrawalLimit: 100 });
  assert.equal((await call(riderApi.getOutstationQuote, booking)).cashAllowed, false);
  await assert.rejects(call(riderApi.createRide, { ...booking, paymentMethod: 'cash' }), /choose online payment/);
  const pending = await call(riderApi.createRide, booking);
  assert.deepEqual([pending.requiresPayment, pending.percent, pending.advanceAmount, pending.fare], [true, 25, 1460, 5840]);
  assert.equal(await M.Ride.countDocuments({ userId }), 0);

  const p = { orderId: pending.razorpay.orderId, paymentId: ids().paymentId, amount: 1460 };
  rzPayments.set(p.paymentId, { id: p.paymentId, order_id: p.orderId, status: 'captured', amount: 146000 });
  assert.equal(await captured(p), 200);
  assert.equal(await captured(p), 200);
  const [row, ...more] = await M.Ride.find({ userId });
  assert.equal(more.length, 0);
  assert.deepEqual([row.fare, row.paymentMethod, row.cod.advanceAmount, row.cod.advanceStatus], [5840, 'online', 1460, 'paid']);

  const driverId = oid();
  await M.Driver.collection.insertOne({ _id: driverId, name: 'D', phone: '9000000002', wallet: { balance: 0 } });
  await M.Ride.updateOne({ _id: row._id }, { $set: { driverId, status: 'ongoing', liveStatus: 'arrived' } });
  await assert.rejects(finish(row, driverId), /₹4380/);
  await payFare({ userId, row, amount: 4380 });
  await finish(row, driverId);
  assert.equal(await credited(driverId), 5256); // 5840 - 10%
});

test('outstation no-show: only after waiting at the pickup; the advance goes to the driver less commission, once', { skip }, async () => {
  const ago = (minutes) => new Date(Date.now() - minutes * 60000);
  const make = (over = {}) => ride({
    serviceType: 'intercity', paymentMethod: 'online', status: 'accepted', liveStatus: 'arriving', fare: 4000, arrivedAt: ago(40),
    lastDriverLocation: { type: 'Point', coordinates: [78.001, 30], updatedAt: new Date() },
    cod: { enabled: true, percent: 25, advanceAmount: 1000, advanceOnlineAmount: 1000, advanceStatus: 'paid', remainingAmount: 3000 }, ...over,
  });
  const report = (r) => asDriver(driverApi.customerNoShowController, r.driverId, r.row);
  for (const [over, message] of [
    [{ arrivedAt: ago(10) }, /wait 20 more/],
    [{ scheduledAt: new Date(Date.now() + 5 * 60000) }, /wait 35 more/],
    [{ lastDriverLocation: { type: 'Point', coordinates: [78.1, 30], updatedAt: new Date() } }, /at the pickup/],
    [{ lastDriverLocation: { type: 'Point', coordinates: [78, 30], updatedAt: ago(30) } }, /at the pickup/],
    [{ serviceType: 'ride' }, /only for an outstation/],
    [{ liveStatus: 'started', status: 'ongoing' }, /only for an outstation/],
  ]) {
    const r = await make(over);
    const out = await report(r);
    assert.equal(out.status, 409);
    assert.match(out.body.message, message);
    assert.equal((await M.Ride.findById(r.row._id)).cod.advanceStatus, 'paid');
  }

  const r = await make();
  const results = await Promise.all([report(r), report(r)]);
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
  const done = await M.Ride.findById(r.row._id);
  assert.deepEqual([done.status, done.cod.advanceStatus, done.cancelReason], ['cancelled', 'forfeited', 'Customer did not come to the pickup']);
  assert.equal(await credited(r.driverId), 900);

  // The background sweep neither refunds it nor pays it again, even if the "paid" mark was lost.
  const { sweepCodAdvanceRefunds } = await import('../src/modules/taxi/services/dispatchService.js');
  await M.Ride.updateOne({ _id: r.row._id }, { $set: { 'cod.compensationPaidAt': null, cancelledAt: ago(5) } });
  await sweepCodAdvanceRefunds();
  assert.equal(await credited(r.driverId), 900);
  await M.WalletTransaction.deleteMany({ driverId: r.driverId }); // as if the credit itself had failed
  await M.Ride.updateOne({ _id: r.row._id }, { $set: { 'cod.compensationPaidAt': null } });
  await Promise.all([sweepCodAdvanceRefunds(), sweepCodAdvanceRefunds()]);
  assert.equal(await credited(r.driverId), 900);
  assert.equal(await taxiWallet(r.userId), 0);
});
