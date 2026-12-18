import test from 'node:test';
import assert from 'node:assert/strict';
import { FoodPageContent } from '../src/modules/food/admin/models/pageContent.model.js';
import { getPublicPageController } from '../src/modules/food/admin/controllers/pageContent.controller.js';

test('seller role reads seller pages, everyone else keeps the shared key', async (t) => {
  const asked = [];
  t.mock.method(FoodPageContent, 'findOne', (q) => { asked.push(q.key); return { lean: async () => null }; });
  const res = { status() { return this; }, json() { return this; } };
  for (const [key, role] of [['terms', 'seller'], ['support', 'seller'], ['terms', 'restaurant'], ['privacy', undefined], ['refund', 'seller']]) {
    await getPublicPageController({ params: { key }, query: { role } }, res, assert.ifError);
  }
  assert.deepEqual(asked, ['terms_seller', 'support_seller', 'terms', 'privacy', 'refund']);
});
