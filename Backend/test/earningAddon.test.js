/** Order-target bonuses. The money tests need a throwaway database: TEST_MONGODB_URI=mongodb://.../x_test */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

let mongoose; let addon; let Offer; let History; let Bonus; let Wallet; let FoodOrder; let Ride;
const ist = (text) => new Date(`${text}+05:30`).getTime();
const day = (text) => new Date(`${text}T00:00:00.000Z`);
const offerOf = (over = {}) => ({ startDate: day('2027-01-01'), endDate: day('2027-12-31'), period: 'daily', ...over });

before(async () => {
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri || 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  addon = await import('../src/modules/food/delivery/services/earningAddon.service.js');
  ({ FoodEarningAddon: Offer } = await import('../src/modules/food/admin/models/earningAddon.model.js'));
  ({ FoodEarningAddonHistory: History } = await import('../src/modules/food/admin/models/earningAddonHistory.model.js'));
  ({ DeliveryBonusTransaction: Bonus } = await import('../src/modules/food/admin/models/deliveryBonusTransaction.model.js'));
  ({ FoodDeliveryWallet: Wallet } = await import('../src/modules/food/delivery/models/deliveryWallet.model.js'));
  ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
  ({ Ride } = await import('../src/modules/taxi/user/models/Ride.js'));
  if (skip) return;
  await mongoose.connect(uri);
  await mongoose.connection.db.dropDatabase();
  await Promise.all([History, Bonus, Wallet].map((model) => model.syncIndexes()));
});
after(async () => {
  if (!skip) {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
  setTimeout(() => process.exit(), 200).unref();
});

test('days run from midnight to midnight in India, first and last day included', () => {
  const at = (text, over) => addon.periodAt(offerOf(over), ist(text));
  assert.equal(at('2026-12-31T23:59'), null);
  assert.equal(at('2027-01-01T00:00').key, 'day:2027-01-01');
  assert.equal(at('2027-12-31T23:59').key, 'day:2027-12-31');
  assert.equal(at('2028-01-01T00:00'), null);
  const week = at('2027-01-06T10:00', { period: 'weekly' }); // a Wednesday
  assert.deepEqual([week.key, week.start, week.end], ['week:2027-01-04', ist('2027-01-04T00:00'), ist('2027-01-11T00:00')]);
  assert.equal(at('2027-05-05T10:00', { period: 'once' }).key, 'once');
});

test('steps of a ladder pay the difference; a stackable offer pays in full', () => {
  const offers = [[24, 280], [7, 80], [15, 170]].map(([requiredOrders, earningAmount], i) => offerOf({ _id: `o${i}`, requiredOrders, earningAmount }));
  const [ladder, extra] = addon.buildLadders([...offers, offerOf({ _id: 'x', requiredOrders: 5, earningAmount: 50, stackable: true })]);
  assert.deepEqual(ladder.steps.map((s) => [s.requiredOrders, s.bonus]), [[7, 80], [15, 90], [24, 110]]);
  assert.equal(ladder.maxAmount, 280);
  assert.deepEqual(extra.steps.map((s) => s.bonus), [50]);
});

test('bonuses are paid once per day, however many times they are checked', { skip }, async () => {
  const partner = new mongoose.Types.ObjectId();
  await Offer.collection.insertMany([ // saved before the new fields existed, like the live ones
    { title: 'Seven', requiredOrders: 7, earningAmount: 80 }, { title: 'Fifteen', requiredOrders: 15, earningAmount: 170 },
  ].map((o) => ({ ...o, startDate: day('2027-01-01'), endDate: day('2027-12-31'), maxRedemptions: 1, currentRedemptions: 0, status: 'active' })));
  const deliver = async (n, at, taxi = 0) => {
    const food = Array.from({ length: n }, () => ({ dispatch: { deliveryPartnerId: partner }, orderStatus: 'delivered', deliveryState: { deliveredAt: new Date(at) } }));
    if (n) await FoodOrder.collection.insertMany(food);
    if (taxi) await Ride.collection.insertMany(Array.from({ length: taxi }, () => ({ driverId: partner, status: 'completed', completedAt: new Date(at) })));
  };
  const award = (at) => Promise.all([1, 2, 3].map(() => addon.awardEarningAddons(partner, at)));
  const paid = async () => (await Wallet.findOne({ deliveryPartnerId: partner }).lean())?.balance || 0;

  const noon = ist('2027-01-05T12:00');
  await deliver(4, noon, 2);
  await award(noon);
  assert.equal(await paid(), 0);
  await deliver(0, noon, 1); // the 7th: food and taxi count together
  await award(noon);
  assert.equal(await paid(), 80);
  await deliver(8, noon);
  await award(noon);
  await award(noon);
  assert.equal(await paid(), 170);

  const progress = await addon.getEarningAddonProgress(partner, noon);
  assert.deepEqual([progress.ladders[0].currentOrders, progress.ladders[0].earnedAmount, progress.ladders[0].nextStep], [15, 170, null]);
  assert.deepEqual(progress.offers.map((o) => [o.targetOrders, o.status]), [[7, 'credited'], [15, 'credited']]);

  // A new day starts at zero and pays again; a delivery just before midnight still counts for its own day.
  const morning = ist('2027-01-06T09:00');
  const fresh = await addon.getEarningAddonProgress(partner, morning);
  assert.deepEqual([fresh.ladders[0].currentOrders, fresh.ladders[0].nextStep.remainingOrders], [0, 7]);
  await deliver(7, ist('2027-01-06T23:59'));
  await award(ist('2027-01-07T00:01'));
  assert.equal(await paid(), 250);
  assert.equal(await Bonus.countDocuments({ deliveryPartnerId: partner }), 3);
  assert.deepEqual((await Offer.find().sort({ requiredOrders: 1 }).lean()).map((o) => o.currentRedemptions), [2, 1]);

  // A crash after the ledger row but before the history was closed: finishing it pays nothing more.
  const [row] = await History.find({ deliveryPartnerId: partner }).lean();
  await History.updateOne({ _id: row._id }, { $set: { status: 'pending' } });
  await addon.creditAddonHistory(row);
  assert.equal(await paid(), 250);
  assert.equal((await History.findById(row._id).lean()).status, 'credited');
});
