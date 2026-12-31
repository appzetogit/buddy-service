/** A main shop's GST number reaches its outlets. Needs TEST_MONGODB_URI=mongodb://.../x_test (it is dropped). */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

const MAIN = '05ABCDE1234F1Z5';
const OTHER = '23ABCDE1234F1Z5';
let mongoose; let R; let S; let docs; let outlets;
before(async () => {
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri || 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  if (skip) return;
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  ({ FoodRestaurant: R } = await import('../src/modules/food/restaurant/models/restaurant.model.js'));
  ({ Seller: S } = await import('../src/modules/quick-commerce/seller/models/seller.model.js'));
  docs = await import('../src/core/verification/verification.service.js');
  outlets = await import('../src/modules/food/restaurant/services/outlets.service.js');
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

const add = async (Model, doc) => (await Model.collection.insertOne(doc)).insertedId;
const numbers = async (Model, path, ids) => Promise.all(ids.map(async (id) => path.split('.').reduce((o, k) => o?.[k], await Model.findById(id).lean()) || ''));

test('restaurant: outlets without a number get the main one; an own number and other shops stay', { skip }, async () => {
  const main = await add(R, { restaurantName: 'Main' });
  const a = await add(R, { restaurantName: 'A', parentRestaurantId: main });
  const b = await add(R, { restaurantName: 'B', parentRestaurantId: main, gstNumber: OTHER });
  const stranger = await add(R, { restaurantName: 'X' });
  await docs.saveDocument('restaurant', String(main), 'gst', { number: MAIN, url: 'https://x.in/g.jpg' });
  assert.deepEqual(await numbers(R, 'gstNumber', [main, a, b, stranger]), [MAIN, MAIN, OTHER, '']);
  const outlet = await R.findById(a).lean();
  assert.deepEqual([outlet.restaurantName, outlet.gstRegistered, outlet.gstImage], ['A', true, 'https://x.in/g.jpg']);

  // An outlet's own number does not go to the others.
  const c = await add(R, { restaurantName: 'C', parentRestaurantId: main });
  await R.findByIdAndUpdate(b, { $set: { gstNumber: OTHER } });
  assert.deepEqual(await numbers(R, 'gstNumber', [c]), ['']);
  // A profile change approved by the admin (findByIdAndUpdate with a string id).
  await R.findByIdAndUpdate(String(main), { $set: { gstNumber: MAIN } }, { new: true });
  assert.deepEqual(await numbers(R, 'gstNumber', [c]), [MAIN]);
  // An existing restaurant grouped later.
  await outlets.groupOutlets(String(main), [String(stranger)]);
  assert.deepEqual(await numbers(R, 'gstNumber', [stranger]), [MAIN]);
});

test('seller: the same through save(), and other changes do nothing', { skip }, async () => {
  const main = await add(S, { shopName: 'Main', name: 'M', phone: '9999999999', documents: {} });
  const a = await add(S, { shopName: 'A', name: 'M', phone: '9999999999', parentSellerId: main, documents: { gstNumber: MAIN.slice(0, 14), panNumber: 'ABCDE1234F' } });
  const doc = await S.findById(main);
  doc.shopName = 'Main 2';
  await doc.save({ validateBeforeSave: false });
  assert.deepEqual(await numbers(S, 'documents.gstNumber', [a]), [MAIN.slice(0, 14)]);
  doc.documents.gstNumber = MAIN;
  await doc.save({ validateBeforeSave: false });
  assert.deepEqual(await numbers(S, 'documents.gstNumber', [main, a]), [MAIN, MAIN]);
  assert.equal((await S.findById(a).lean()).documents.panNumber, 'ABCDE1234F');
});
