/** APIs behind the app crash reports. Needs a throwaway database: TEST_MONGODB_URI=mongodb://.../x_test */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

let mongoose;
before(async () => {
  if (skip) return;
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri, REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  await mongoose.connect(uri);
  await mongoose.connection.db.dropDatabase();
});
after(async () => {
  if (skip) return;
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
  setTimeout(() => process.exit(), 200).unref();
});

test('a push token is saved for a driver who logged in with the identity id', { skip }, async () => {
  const fcm = await import('../src/core/notifications/firebase.service.js');
  const { FoodDeliveryPartner } = await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
  const identityId = new mongoose.Types.ObjectId();
  const _id = new mongoose.Types.ObjectId();
  await FoodDeliveryPartner.collection.insertOne({ _id, identityId, name: 'D', phone: '9000000000', status: 'approved', fcmTokenMobile: ['old'] });
  const tokens = async () => (await FoodDeliveryPartner.findById(_id).lean()).fcmTokenMobile;
  await fcm.upsertFirebaseDeviceToken({ ownerType: 'DRIVER', ownerId: String(identityId), token: 'new', platform: 'mobile' });
  assert.deepEqual(await tokens(), ['old', 'new']);
  assert.deepEqual(await fcm.listOwnerTokens({ ownerType: 'DELIVERY_PARTNER', ownerId: String(_id) }), ['old', 'new']);
  await fcm.removeFirebaseDeviceToken({ ownerType: 'DRIVER', ownerId: String(identityId), token: 'old', platform: 'mobile' });
  assert.deepEqual(await tokens(), ['new']);
  await assert.rejects(
    fcm.upsertFirebaseDeviceToken({ ownerType: 'DRIVER', ownerId: String(new mongoose.Types.ObjectId()), token: 'x', platform: 'mobile' }),
    { statusCode: 409 },
  );
});

test('refund and cashback history', { skip }, async () => {
  const wallet = await import('../src/modules/food/user/services/userWallet.service.js');
  const userId = String(new mongoose.Types.ObjectId());
  const empty = await wallet.getRefundHistory(userId);
  assert.deepEqual([empty.totalRefunded, empty.refunds, empty.pagination.total], [0, [], 0]);
  assert.deepEqual((await wallet.getCashbackHistory(userId)).items, []);
  await wallet.refundWalletBalance(userId, 120.5, 'Refund A', { orderId: 'O1' });
  await wallet.refundWalletBalance(userId, 30, 'Refund B', { orderId: 'O2' });
  await wallet.deductWalletBalance(userId, 10);
  const page = await wallet.getRefundHistory(userId, { limit: '1' });
  assert.equal(page.totalRefunded, 150.5);
  assert.equal(page.refunds.length, 1);
  assert.deepEqual([page.pagination.total, page.pagination.totalPages], [2, 2]);
  assert.equal((await wallet.getCashbackHistory(userId)).totalEarned, 0);
});

test('an unreadable excel is a clear 4xx, not a server error', { skip }, async () => {
  const { parseWorkbookRows } = await import('../src/modules/food/shared/bulkImport.service.js');
  await assert.rejects(parseWorkbookRows(Buffer.from('not an excel file')), /could not be read/);
});
