import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDroppedRestaurantRefundAmount } from '../src/modules/food/orders/services/order-lifecycle.policy.js';
import { resolveOrderTaxTotal } from '../src/modules/quick-commerce/utils/returnRefundCalculation.helpers.js';

const order = (pricing) => ({
  pricing: {
    foodSubtotal: 200, subtotal: 200, packagingFee: 20,
    restaurantGroups: [{ restaurantId: 'r1', subtotal: 100, packagingFee: 10 }, { restaurantId: 'r2', subtotal: 100, packagingFee: 10 }],
    ...pricing,
  },
});

test('food drop refund: GST on delivery/platform fee is not given back', () => {
  // food GST 10 + delivery GST 7 + platform GST 1 + packaging GST 2 = tax 20
  const r = computeDroppedRestaurantRefundAmount(order({ tax: 20, foodTax: 10, feeGst: 10, packagingGst: 2 }), 'r1');
  assert.equal(r.taxShare, 5 + 1); // half of food GST + half of packaging GST
  assert.equal(r.amount, 100 + 10 + 6);
});
test('food drop refund: older orders (no foodTax) behave as before', () => {
  const r = computeDroppedRestaurantRefundAmount(order({ tax: 10 }), 'r1');
  assert.equal(r.taxShare, 5);
});
test('QC returns refund only product GST, not the GST on fees', () => {
  assert.equal(resolveOrderTaxTotal({ tax: 30, feeGst: 12 }), 18);
  assert.equal(resolveOrderTaxTotal({ tax: 30 }), 30);
});
