import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRestaurantStatement, buildRiderStatement, istRange } from '../src/modules/common/statement/statement.js';

const by = (st, title) => st.sections.find((s) => s.title === title);
const amt = (sec, label) => sec.lines.find((l) => l.label === label)?.amount;

test('days are Indian days; no dates means since the beginning', () => {
  const r = istRange({ startDate: '2026-12-01', endDate: '2026-12-15' });
  assert.equal(r.$gte.toISOString(), '2026-11-30T18:30:00.000Z');
  assert.equal(r.$lte.toISOString(), '2026-12-15T18:29:59.999Z');
  assert.equal(istRange({}), null);
  assert.equal(istRange({ startDate: 'junk' }), null);
});

test('restaurant: sales + deductions = earning, and customer lines add up to the bill', () => {
  const st = buildRestaurantStatement(
    [
      {
        order: { pricing: { subtotal: 100, packagingFee: 10, tax: 5, deliveryFee: 40, deliveryDiscount: 10, platformFee: 4, discount: 20, total: 134 } },
        settlement: { foodAmount: 100, packagingFee: 10, commission: 15, couponDiscount: 20, restaurantPayout: 75 },
      },
      // Legacy order: payout does not follow the formula.
      { order: { pricing: { subtotal: 50, total: 50 } }, settlement: { foodAmount: 50, commission: 5, restaurantPayout: 40 } },
    ],
    [{ status: 'approved', amount: 60 }, { status: 'pending', amount: 10 }, { status: 'rejected', amount: 99 }],
  );
  assert.equal(st.net, 115);
  assert.equal(by(st, 'Your sales').amount + by(st, 'Deductions').amount, st.net);
  assert.equal(amt(by(st, 'Deductions'), 'Other adjustments'), -5);
  assert.equal(by(st, 'Total customer paid').amount, 184);
  assert.equal(amt(by(st, 'Total customer paid'), 'Tip & other charges'), 5);
  assert.equal(by(st, 'Withdrawals').amount, 70);
});

test('rider: trips by service plus extras = earning, cash stays apart', () => {
  const st = buildRiderStatement(
    [{ _id: 'food', trips: 2, earning: 30, cash: 200 }, { _id: 'quick', trips: 1, earning: 20 }, { _id: 'parcel', trips: 1, earning: 81, cash: 90 }],
    [{ reference: 'Gig extra: Lunch', amount: 10 }, { reference: 'Diwali', amount: 50 }],
    [{ amount: 100 }],
  );
  assert.equal(st.net, 191);
  assert.equal(st.orders, 4);
  assert.equal(amt(by(st, 'Trip earnings'), 'Marketplace (1)'), 20);
  assert.equal(amt(by(st, 'Extra earnings'), 'Gig extra'), 10);
  assert.equal(by(st, 'Cash collected from customers').amount, 290);
});
