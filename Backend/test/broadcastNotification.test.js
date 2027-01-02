/** Broadcast to every audience, one person, and the 48-hour deletion. DB: TEST_MONGODB_URI=mongodb://.../x_test */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

let mongoose; let svc; let inbox; let Inbox; let Broadcast; let SellerInbox; let db; const ids = {};
const adminId = '6a5f1adf4be23b2ab462db44';
before(async () => {
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri || 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  if (skip) return;
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  svc = await import('../src/modules/food/admin/services/notificationBroadcast.service.js');
  inbox = await import('../src/core/notifications/notification.service.js');
  ({ FoodNotification: Inbox } = await import('../src/core/notifications/models/notification.model.js'));
  ({ BroadcastNotification: Broadcast } = await import('../src/core/notifications/models/notificationBroadcast.model.js'));
  ({ SellerNotification: SellerInbox } = await import('../src/modules/quick-commerce/seller/models/sellerNotification.model.js'));
  await mongoose.connect(uri);
  await mongoose.connection.db.dropDatabase();
  await Promise.all([Inbox, Broadcast, SellerInbox].map((m) => m.createIndexes()));
  db = (name) => mongoose.model(name).collection;
  const add = async (key, model, doc) => { ids[key] = String((await db(model).insertOne(doc)).insertedId); };
  await add('user', 'FoodUser', { name: 'Asha', phone: '9000000001', isActive: true });
  await add('off', 'FoodUser', { name: 'Blocked', phone: '9000000002', isActive: false });
  await add('res', 'FoodRestaurant', { restaurantName: 'Dhaba (1)', ownerPhone: '9000000003', status: 'approved' });
  await add('rider', 'FoodDeliveryPartner', { name: 'Ravi', phone: '9000000004', status: 'approved' });
  await add('seller', 'Seller', { shopName: 'Kirana', phone: '9000000005', approvalStatus: 'approved' });
  await add('gone', 'Seller', { shopName: 'Old shop', phone: '9000000006', approvalStatus: 'approved', accountStatus: 'deleted' });
});
after(async () => {
  if (!skip) {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
  setTimeout(() => process.exit(), 200).unref();
});
const send = (body) => svc.createBroadcastNotification({ body: { title: 'T', message: 'M', ...body }, adminId });

test('each audience reaches the right people, sellers included', { skip }, async () => {
  const counts = {};
  for (const targetType of ['ALL', 'ALL_QC', 'USER', 'RESTAURANT', 'DELIVERY', 'SELLER']) {
    counts[targetType] = (await send({ targetType })).broadcast.targetCount;
  }
  assert.deepEqual(counts, { ALL: 4, ALL_QC: 3, USER: 1, RESTAURANT: 1, DELIVERY: 1, SELLER: 1 });
  assert.equal(await SellerInbox.countDocuments({ sellerId: ids.seller }), 3);
  assert.equal(await Inbox.countDocuments({ ownerType: 'USER', ownerId: ids.user }), 3);
  await assert.rejects(send({ targetType: 'NOBODY' }), /targetType is invalid/);
});

test('picked people of every kind get it; blocked, deleted and made-up ones do not', { skip }, async () => {
  const pick = (ownerType, key) => ({ ownerType, ownerId: ids[key] });
  const { broadcast } = await send({ targetType: 'CUSTOM', targets: [pick('USER', 'user'), pick('USER', 'off'), pick('RESTAURANT', 'res'), pick('DELIVERY_PARTNER', 'rider'), pick('SELLER', 'seller'), pick('SELLER', 'gone'), { ownerType: 'ADMIN', ownerId: adminId }] });
  assert.deepEqual(broadcast.targets.map((t) => t.label).sort(), ['Asha', 'Dhaba (1)', 'Kirana', 'Ravi']);
  await assert.rejects(send({ targetType: 'CUSTOM', targets: [] }), /at least one/);
  await assert.rejects(send({ targetType: 'CUSTOM', targets: [pick('SELLER', 'gone')] }), /No active recipients/);

  const removed = await svc.deleteBroadcastNotification(broadcast._id);
  assert.equal(removed.deletedInboxCount, 4);
});

test('the picker searches by name and phone', { skip }, async () => {
  const find = async (ownerType, search) => (await svc.searchBroadcastRecipients({ ownerType, search })).items.map((i) => i.label);
  assert.deepEqual(await find('SELLER', 'kir'), ['Kirana']);
  assert.deepEqual(await find('RESTAURANT', 'dhaba (1'), ['Dhaba (1)']);
  assert.deepEqual(await find('USER', '0002'), []);
  await assert.rejects(find('ADMIN', ''), /ownerType is invalid/);
});

test('saved for 48 hours, and an owner can hold more than one ordinary notification', { skip }, async () => {
  const ttl = async (m, name) => (await m.collection.indexes()).find((i) => i.name === name)?.expireAfterSeconds;
  assert.equal(await ttl(Broadcast, 'broadcast_ttl'), 172800);
  assert.equal(await ttl(Inbox, 'inbox_ttl'), 172800);
  const row = await SellerInbox.findOne({ sellerId: ids.seller }).lean();
  assert.ok(Math.abs(row.expiresAt - row.createdAt - 172800000) < 60000);
  for (const title of ['One', 'Two']) await inbox.createInboxNotifications({ notifications: [{ ownerType: 'USER', ownerId: ids.off, title, message: 'm' }] });
  assert.equal(await Inbox.countDocuments({ ownerId: ids.off }), 2);
});
