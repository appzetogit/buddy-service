/** Full day gig offer: who is in, what counts, rejects, paying once. DB: TEST_MONGODB_URI=mongodb://.../x_test */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

let mongoose; let svc; let Day; let Partner; let Booking; let Wallet; let Ledger; let zone; let other; let taxiZone;
const H = 3600000;
const START = Date.parse('2027-01-05T07:00:00+05:30');
const at = (hour, min = 0) => new Date(START + hour * H + min * 60000); // hours after 7 AM
const TERMS = { popupTitle: 'Offer', message: 'M', rules: ['One', ' ', 'Two'], isActive: true, amount: 400, requiredMinutes: 120, graceMinutes: 10, maxRejects: 1 };

before(async () => {
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri || 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  if (skip) return;
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  svc = await import('../src/modules/common/gigs/gigOffer.service.js');
  ({ GigOfferDay: Day } = await import('../src/modules/common/gigs/gigOffer.model.js'));
  ({ GigBooking: Booking } = await import('../src/modules/common/gigs/gig.model.js'));
  ({ FoodDeliveryPartner: Partner } = await import('../src/modules/food/delivery/models/deliveryPartner.model.js'));
  ({ FoodDeliveryWallet: Wallet } = await import('../src/modules/food/delivery/models/deliveryWallet.model.js'));
  ({ DeliveryBonusTransaction: Ledger } = await import('../src/modules/food/admin/models/deliveryBonusTransaction.model.js'));
  await mongoose.connect(uri);
  await mongoose.connection.db.dropDatabase();
  await Promise.all([Day.createIndexes(), Ledger.createIndexes()]);
  const zones = mongoose.model('FoodZone').collection;
  const box = (lat) => [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => ({ latitude: lat + a, longitude: 79 + b }));
  zone = (await zones.insertOne({ name: 'Kashipur', coordinates: box(29) })).insertedId;
  taxiZone = (await mongoose.model('TaxiZone').collection.insertOne({ name: 'Uttarakhand', geometry: { type: 'Polygon', coordinates: [[[78, 28], [84, 28], [84, 30], [78, 30], [78, 28]]] } })).insertedId;
  other = (await zones.insertOne({ name: 'Indore', coordinates: box(22) })).insertedId;
});
after(async () => {
  if (!skip) {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
  setTimeout(() => process.exit(), 200).unref();
});

/** A rider with `slots` one-hour gigs from 7 AM. */
const rider = async (slots, zoneId = zone, extra = {}) => {
  const { insertedId } = await Partner.collection.insertOne({ name: 'R', phone: String(Math.random()), status: 'approved', zone: zoneId, availabilityStatus: 'online', lastLat: 29, lastLng: 79, ...extra });
  if (slots) await Booking.collection.insertMany(Array.from({ length: slots }, (_, i) => ({ partnerId: insertedId, date: '2027-01-05', status: 'booked', startMin: 420 + i * 60, endMin: 480 + i * 60, startAt: at(i), endAt: at(i + 1), ordersCount: 1, services: ['food', 'taxi'] })));
  return insertedId;
};
const gps = (id, now, extra = {}) => Partner.collection.updateOne({ _id: id }, { $set: { lastLocationAt: now, ...extra } });
const run = async (id, fromMin, toMin, extra) => {
  for (let m = fromMin; m < toMin; m += 1) {
    await gps(id, at(0, m), extra);
    await svc.tickGigOffer(at(0, m));
  }
};
const reset = async (terms = {}) => {
  await Promise.all([Day.deleteMany({}), Partner.deleteMany({}), Booking.deleteMany({})]);
  await svc.saveOfferSettings({ ...TERMS, zones: { food: [zone] }, ...terms }, at(-5));
};

test('only riders with enough booked hours in an offer zone are in', { skip }, async () => {
  await reset();
  const [full, short, elsewhere] = [await rider(2), await rider(1), await rider(2, other)];
  await svc.tickGigOffer(at(-1));
  assert.equal(await Day.countDocuments(), 0);
  await svc.tickGigOffer(at(0));
  assert.deepEqual((await Day.find().lean()).map((d) => String(d.partnerId)), [String(full)]);
  assert.equal((await svc.riderOffer(elsewhere, at(-2))).offer, null);
  const view = await svc.riderOffer(short, at(-2));
  assert.deepEqual([view.offer.amount, view.upcoming[0].qualifies], [400, false]);
});

test('offer off, or switched on after the shift began: nobody is enrolled', { skip }, async () => {
  await reset({ isActive: false });
  await rider(2);
  await svc.tickGigOffer(at(0));
  await svc.saveOfferSettings({ ...TERMS, zones: { food: [zone] } }, at(0, 30));
  await svc.tickGigOffer(at(0, 31));
  assert.equal(await Day.countDocuments(), 0);
});

test('a minute counts once, and only online, with fresh GPS, inside the zone', { skip }, async () => {
  await reset();
  const id = await rider(3);
  await gps(id, at(0));
  await Promise.all([svc.tickGigOffer(at(0)), svc.tickGigOffer(at(0))]);
  await svc.tickGigOffer(new Date(at(0).getTime() + 30000));
  const day = () => Day.findOne({ partnerId: id }).lean();
  assert.equal((await day()).workedMinutes, 1);
  for (const [extra, reason] of [[{ availabilityStatus: 'offline' }, 'offline'], [{ availabilityStatus: 'online', lastLat: 22 }, 'outside_zone'], [{ lastLat: 29, lastLocationAt: at(0) }, 'no_gps']]) {
    await gps(id, at(0, 10), extra);
    await svc.tickGigOffer(at(0, 10));
    assert.deepEqual([(await day()).pauseReason, (await day()).workedMinutes], [reason, 1]);
  }
});

test('full hours complete it; the admin pays once', { skip }, async () => {
  await reset();
  const id = await rider(3);
  await run(id, 0, 120);
  const day = await Day.findOne({ partnerId: id }).lean();
  assert.deepEqual([day.status, day.workedMinutes], ['completed', 120]);
  await Promise.allSettled([svc.payOfferDay(day._id), svc.payOfferDay(day._id)]);
  await assert.rejects(svc.payOfferDay(day._id), /already/);
  assert.equal((await Wallet.findOne({ deliveryPartnerId: id }).lean()).balance, 400);
  assert.equal(await Ledger.countDocuments({ deliveryPartnerId: id }), 1);
  const list = await svc.listOfferDays({ date: '2027-01-05' });
  assert.deepEqual([list.counts.paid.riders, list.days[0].zones, list.days[0].orders], [1, [{ service: 'food', name: 'Kashipur' }], 3]);
});

test('a short break is forgiven at the end of the day, a long one is not', { skip }, async () => {
  await reset();
  const [ok, late] = [await rider(2), await rider(2)];
  for (let m = 0; m <= 120; m += 1) {
    if (m >= 9) await gps(ok, at(0, m));
    if (m >= 20) await gps(late, at(0, m));
    await svc.tickGigOffer(at(0, m));
  }
  const of = async (id) => { const d = await Day.findOne({ partnerId: id }).lean(); return [d.status, d.workedMinutes, d.failReason]; };
  assert.deepEqual(await of(ok), ['completed', 111, '']);
  assert.deepEqual(await of(late), ['failed', 100, 'hours']);
  await assert.rejects(svc.payOfferDay((await Day.findOne({ partnerId: late }).lean())._id), /not completed/);
});

test('a taxi zone is separate: its riders are in, and the whole taxi area counts', { skip }, async () => {
  await reset({ zones: { taxi: [taxiZone] } });
  const taxi = await rider(2, zone, { taxiZoneId: taxiZone, lastLng: 83 }); // outside the Food zone, inside the Taxi one
  const foodOnly = await rider(2);
  await gps(taxi, at(0));
  await svc.tickGigOffer(at(0));
  const days = await Day.find().lean();
  assert.deepEqual(days.map((d) => [String(d.partnerId), d.zone, String(d.taxiZoneId), d.workedMinutes]), [[String(taxi), null, String(taxiZone), 1]]);
  assert.equal((await svc.riderOffer(foodOnly, at(-2))).offer, null);
  const { offer } = await svc.riderOffer(taxi, at(-2));
  assert.deepEqual([offer.services, offer.popup.title, offer.popup.rules], [['taxi'], 'Offer', ['One', 'Two']]);
});

test('one reject is allowed, the same order counts once, the next order ends it', { skip }, async () => {
  await reset();
  const id = await rider(2);
  await svc.tickGigOffer(at(0));
  const status = async () => (await Day.findOne({ partnerId: id }).lean()).status;
  for (const order of ['a', 'a']) await svc.recordGigReject(id, order, at(0, 5));
  assert.equal(await status(), 'running');
  await svc.recordGigReject(id, 'b', at(0, 6));
  assert.equal(await status(), 'failed');
});

test('a day keeps the terms it started with; bad settings are refused', { skip }, async () => {
  await reset();
  const id = await rider(2);
  await svc.tickGigOffer(at(0));
  await svc.saveOfferSettings({ ...TERMS, amount: 100, isActive: false, zones: {} }, at(0, 5));
  assert.equal((await Day.findOne({ partnerId: id }).lean()).amount, 400);
  for (const bad of [{ zones: { food: [] } }, { zones: { food: [String(taxiZone)] } }, { popupTitle: ' ' }, { rules: ['x'.repeat(301)] }, { amount: 0 }, { amount: '' }, { graceMinutes: 120 }, { maxRejects: -1 }]) {
    await assert.rejects(svc.saveOfferSettings({ ...TERMS, zones: { food: [zone] }, ...bad }), /./);
  }
});
