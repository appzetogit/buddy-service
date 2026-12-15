import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessageBody } from '../src/core/notifications/firebase.service.js';

test('new order push is tagged order_<mongo id> so the apps can take it down', () => {
  const m = buildMessageBody({ title: 'New order', ring: true, data: { type: 'new_order', orderId: 'FOD-1', orderMongoId: 'abc' } });
  assert.equal(m.android.notification.tag, 'order_abc');
  assert.ok(m.android.notification.channel_id);
  assert.equal(m.notification.title, 'New order');
});

test('other pushes are not tagged, so they never replace or vanish with the offer', () => {
  const m = buildMessageBody({ title: 'Order cancelled', data: { type: 'order_cancelled', orderId: 'abc' } });
  assert.equal('tag' in m.android.notification, false);
});

test('a data-only push draws nothing in the tray', () => {
  const m = buildMessageBody({ title: 'x', dataOnly: true, data: { type: 'order_taken', orderId: 'abc' } });
  assert.equal(m.notification, undefined);
  assert.equal(m.android.notification, undefined);
  assert.equal(m.android.priority, 'high');
});

test('offer push tells the over-other-apps card the same time as the text says', async () => {
  const { buildOfferPushData } = await import('../src/modules/food/orders/services/order.helpers.js');
  const d = buildOfferPushData({ orderMongoId: 'abc', offerTimeoutSec: 60 });
  assert.equal(d.acceptTimeoutSeconds, '60');
  assert.equal(d.offerTimeoutSec, '60');
});
