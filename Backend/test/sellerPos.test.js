import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeSellerOrders, withUnseenCancelled } from '../src/modules/quick-commerce/controllers/sellerPos.controller.js';

test('only delivered orders count as money; cancelled and repeat customers are counted', () => {
  const now = new Date('2026-12-18T10:00:00Z');
  const o = (status, date, phone, receivable) => ({ status, createdAt: date, customer: { phone }, pricing: { subtotal: 100, commission: 10, receivable } });
  const s = summarizeSellerOrders([
    o('delivered', '2026-12-10T10:00:00Z', '1', 90),
    o('delivered', '2026-03-10T10:00:00Z', '1', 80),
    o('delivered', '2025-12-10T10:00:00Z', '2', 70),
    o('cancelled', '2026-12-11T10:00:00Z', '3', 90),
    o('pending', '2026-12-12T10:00:00Z', '3', 90),
  ], now);
  assert.equal(s.completedOrders, 3);
  assert.equal(s.cancelledOrders, 1);
  assert.equal(s.activeOrders, 1);
  assert.equal(s.sellerEarning, 240);
  assert.equal(s.monthlyEarning, 90);
  assert.equal(s.yearlyEarning, 170);
  assert.equal(s.commission, 30);
  assert.equal(s.totalCustomers, 3);
  assert.equal(s.repeatCustomers, 2);
});

test('cancelled-before-the-seller orders are counted once', () => {
  const all = withUnseenCancelled([{ orderId: 'A', status: 'cancelled' }], [
    { orderId: 'A', orderStatus: 'cancelled_by_user' }, { orderId: 'B', orderStatus: 'cancelled_by_admin' }, { orderId: 'C', orderStatus: 'placed' },
  ]);
  assert.deepEqual(all.map((o) => o.orderId), ['A', 'B']);
});
