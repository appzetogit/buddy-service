/** Membership on real bills and rides. Needs a throwaway database: TEST_MONGODB_URI=mongodb://.../x_test */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

let mongoose; let service; let calculateOrderPricing; let calculateQuickPricing; let rides;
let userId;
const models = {};
// Straight-line km north of the shop.
const SHOP = [79, 29];
const kmAway = (km) => [SHOP[0], SHOP[1] + km / 111.195];

before(async () => {
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri || 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  if (skip) return;
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  service = await import('../src/core/membership/membership.service.js');
  Object.assign(models, await import('../src/core/membership/membership.model.js'));
  ({ calculateOrderPricing } = await import('../src/modules/food/orders/services/order-pricing.service.js'));
  ({ calculateQuickPricing } = await import('../src/modules/quick-commerce/admin/services/billing.service.js'));
  rides = await import('../src/modules/taxi/services/rideMembership.js');
  ({ Ride: models.Ride } = await import('../src/modules/taxi/user/models/Ride.js'));
  ({ FoodRestaurant: models.Restaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js'));
  ({ FoodItem: models.Item } = await import('../src/modules/food/admin/models/food.model.js'));
  ({ FoodDeliveryCommissionRule: models.Rule } = await import('../src/modules/food/admin/models/deliveryCommissionRule.model.js'));
  await mongoose.connect(uri);
  await mongoose.connection.db.dropDatabase();
  await models.MembershipUsage.syncIndexes();
  userId = new mongoose.Types.ObjectId();
  const plan = await service.savePlan({
    name: 'Gold', tier: 'gold', price: 399, durationValue: 1, durationUnit: 'month',
    benefits: {
      food: { enabled: true, charges: ['delivery'], maxOrders: 1, freeKm: 4, perKm: 10 },
      quick: { enabled: true, charges: ['delivery'], maxOrders: 5, freeKm: 4, perKm: 10 },
      taxi: { enabled: true, charges: ['platformFee', 'fareDiscount'], discountPercent: 10, discountMax: 30 },
    },
  });
  await models.UserMembership.create({
    userId, planId: plan._id, plan: { ...plan.toObject(), benefits: plan.toObject().benefits },
    status: 'active', startsAt: new Date(), expiresAt: new Date(Date.now() + 86400000),
  });
});
after(async () => {
  if (!skip) {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
  setTimeout(() => process.exit(), 200).unref();
});

test('Food bill: the member pays only the extra km, the rider is paid the same', { skip }, async () => {
  await models.Rule.collection.insertOne({ name: '0-20', minDistance: 0, maxDistance: 20, userCharge: 80, deliveryBoyFee: 60, basePayout: 80, commissionPerKm: 0, status: true });
  const restaurantId = (await models.Restaurant.collection.insertOne({ restaurantName: 'R', status: 'approved', isAcceptingOrders: true, location: { type: 'Point', coordinates: SHOP, latitude: SHOP[1], longitude: SHOP[0] } })).insertedId;
  const itemId = (await models.Item.collection.insertOne({ name: 'Roti', price: 100, restaurantId, approvalStatus: 'approved', isAvailable: true })).insertedId;
  const bill = async (km, who = userId) => (await calculateOrderPricing(String(who), {
    items: [{ itemId: String(itemId), quantity: 1, restaurantId: String(restaurantId) }],
    deliveryAddress: { location: { type: 'Point', coordinates: kmAway(km) } },
  })).pricing;

  const near = await bill(2);
  assert.deepEqual([near.deliveryFee - near.deliveryDiscount, near.total], [0, 100]);

  const far = await bill(6);
  const { extraKm, extraCharge } = far.membership.deliveryRule;
  assert.ok(extraKm > 0);
  assert.equal(extraCharge, Math.min(80, Math.round(extraKm * 10)));
  assert.equal(far.deliveryFee - far.deliveryDiscount, extraCharge);
  assert.equal(far.total, 100 + extraCharge);
  assert.equal(far.platformSubsidy, 80 - extraCharge);

  const stranger = await bill(6, new mongoose.Types.ObjectId());
  assert.equal(stranger.total, 180);
  assert.equal(far.deliveryFeeBreakdown.riderFee, stranger.deliveryFeeBreakdown.riderFee);

  // The single free Food order is used up: the next bill is the normal one.
  await service.recordUsage({ userId, membershipId: far.membership.membershipId, service: 'food', refType: 'food_order', refId: 'a', waived: far.membership.waived });
  const after1 = await bill(6);
  assert.deepEqual([after1.membership.limitReached, after1.total], [true, 180]);
  assert.equal(await service.revertUsage('food_order', 'a'), true); // cancelled: the free order comes back
  assert.equal((await bill(2)).total, 100);
});

test('Marketplace bill: same rule, and an order with nothing free uses no free order', { skip }, async () => {
  const bill = async (km, who) => (await calculateQuickPricing({ subtotal: 100, distanceKm: km, userId: who })).pricing;
  const { QuickFeeSettings } = await import('../src/modules/quick-commerce/admin/models/feeSettings.model.js');
  await QuickFeeSettings.create({ isActive: true, deliveryFeeRanges: [{ min: 0, max: 50, fee: 90 }] });
  assert.equal((await bill(6, null)).deliveryFee, 90);
  const member = await bill(6, userId);
  assert.deepEqual([member.deliveryFee, member.total], [20, 120]);
  assert.equal((await bill(3, userId)).deliveryFee, 0);
  const used = async () => (await models.UserMembership.findOne({ userId }).lean()).usage.quick;
  const before1 = await used();
  await service.recordUsage({ userId, membershipId: member.membership.membershipId, service: 'quick', refType: 'quick_order', refId: 'z', waived: {} });
  assert.equal(await used(), before1);
});

test('Taxi: booking fee and cashback are saved on the ride once', { skip }, async () => {
  const _id = (await models.Ride.collection.insertOne({ userId, serviceType: 'ride', fare: 209, pricingSnapshot: { rider_platform_fee: 9 } })).insertedId;
  const ride = { _id, userId, serviceType: 'ride', fare: 209, pricingSnapshot: { rider_platform_fee: 9 } };
  await rides.applyRideMembership(ride);
  const saved = await models.Ride.collection.findOne({ _id });
  assert.deepEqual(saved.membership.waived, { platformFee: 9, fareDiscount: 20 });
  assert.equal(saved.membership.total, 29);
  const m = await models.UserMembership.findOne({ userId }).lean();
  assert.deepEqual([m.usage.taxi, m.savings.taxi], [1, 29]);
});
