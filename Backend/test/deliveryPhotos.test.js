import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDeliveryPhotos } from '../src/modules/food/orders/services/dropProof.util.js';

test('admin order photos: pickup per store (no repeats) and drop per rider', () => {
  const out = buildDeliveryPhotos({
    pickups: [
      { restaurantName: 'A', billImageUrl: '/uploads/a.webp', pickedAt: '2026-12-22T10:00:00Z' },
      { restaurantName: 'B', billImageUrl: null },
    ],
    deliveryState: { lastPickupBillImageUrl: '/uploads/a.webp', billImageUrl: '/uploads/qc.webp' },
    deliveryVerification: { dropProof: { imageUrl: '/uploads/drop.webp', uploadedAt: '2026-12-22T11:00:00Z' } },
  });
  assert.deepEqual(out.pickup.map((p) => p.imageUrl), ['/uploads/a.webp', '/uploads/qc.webp']);
  assert.equal(out.pickup[0].label, 'A');
  assert.deepEqual(out.drop.map((d) => d.imageUrl), ['/uploads/drop.webp']);
});

test('admin order photos: nothing uploaded gives empty lists', () => {
  assert.deepEqual(buildDeliveryPhotos({}), { pickup: [], drop: [] });
});
