import test from 'node:test';
import assert from 'node:assert/strict';
import { Seller } from '../src/modules/quick-commerce/seller/models/seller.model.js';
import { dropPendingOpeningHours, splitSellerReviewablePatch } from '../src/modules/quick-commerce/shared/pendingProfileChanges.js';

test('opening hours skip review, other shop fields do not', () => {
  const split = (shopInfo) => splitSellerReviewablePatch({ shopInfo: {} }, { shopInfo }, { requiresReview: true });
  assert.equal(split({ openingHours: '9:00 AM - 10:00 PM' }).shouldStage, false);
  assert.deepEqual(split({ openingHours: '9:00 AM - 10:00 PM', zoneId: 'z' }).stagedPatch, { shopInfo: { zoneId: 'z' } });
});

test('saving hours clears only the old hours request', () => {
  const pending = (proposed) => ({ hasPendingUpdate: true, proposed });
  assert.equal(dropPendingOpeningHours(pending({ shopInfo: { openingHours: 'x' } })), undefined);
  assert.deepEqual(
    dropPendingOpeningHours(pending({ name: 'A', shopInfo: { openingHours: 'x', shopImage: 'i' } })).proposed,
    { name: 'A', shopInfo: { shopImage: 'i' } },
  );

  const seller = Seller.hydrate({ _id: '6ad88bc0da4bec6fe490c701', pendingProfileChanges: pending({ shopInfo: { openingHours: 'x' } }) });
  seller.set('pendingProfileChanges', dropPendingOpeningHours(seller.toObject().pendingProfileChanges));
  assert.ok(!seller.toObject().pendingProfileChanges?.hasPendingUpdate);
});
