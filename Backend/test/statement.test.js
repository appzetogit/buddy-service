import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRestaurantStatement, buildRiderStatement, istRange } from '../src/modules/common/statement/statement.js';
import { periodText, renderStatement } from '../src/modules/common/statement/statementPdf.js';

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
  assert.equal(st.net, 115); // exactly what is paid out: 75 + 40
  assert.equal(st.netLabel, 'Net earning (A + B + C)');
  assert.equal(st.sections.filter((s) => s.inNet).reduce((n, s) => n + s.amount, 0), st.net);
  const paid = by(st, '(A) Order Value');
  assert.equal(paid.amount, 145); // items + packaging + GST - own coupon; no delivery, platform fee or tip
  assert.equal(amt(paid, 'Vendor Discounts (Coupon based)'), -20);
  assert.equal(amt(paid, 'Buddy Discounts'), undefined);
  assert.equal(amt(paid, 'Delivery Fee'), undefined);
  assert.equal(amt(by(st, '(B) Total Fees'), 'Platform Fee'), undefined);
  assert.equal(amt(by(st, '(B) Total Fees'), 'Commission'), -20);
  assert.equal(amt(by(st, '(C) Adjustments'), 'Other adjustments'), -5);
  assert.equal(by(st, 'Withdrawals').amount, 70);
});

test('restaurant: a Buddy coupon and a shared order still end at the payout', () => {
  const st = buildRestaurantStatement([
    {
      order: { pricing: { subtotal: 300, discount: 50, total: 250 } },
      settlement: { foodAmount: 100, commission: 10, restaurantPayout: 90 },
    },
  ]);
  assert.equal(st.net, 90);
  assert.equal(amt(by(st, '(C) Adjustments'), 'Discounts paid by Buddy'), 50);
  assert.equal(amt(by(st, '(C) Adjustments'), 'Items of other restaurants'), -200);
});

test('nothing in the period: zeros, no empty Adjustments', () => {
  const st = buildRestaurantStatement([]);
  assert.equal(st.net, 0);
  assert.equal(st.netLabel, 'Net earning (A + B)');
});

test('rider: trips by service plus extras = earning, cash stays apart', () => {
  const st = buildRiderStatement(
    [{ _id: 'food', trips: 2, earning: 30, cash: 200 }, { _id: 'quick', trips: 1, earning: 20 }, { _id: 'parcel', trips: 1, earning: 81, cash: 90 }],
    [{ reference: 'Gig extra: Lunch', amount: 10 }, { reference: 'Diwali', amount: 50 }],
    [{ amount: 100 }],
  );
  assert.equal(st.net, 191);
  assert.equal(st.orders, 4);
  assert.equal(amt(by(st, '(A) Trip Earnings'), 'Marketplace (1)'), 20);
  assert.equal(amt(by(st, '(B) Extra Earnings'), 'Gig Extra'), 10);
  assert.equal(by(st, 'Cash Collected from Customers').amount, 290);
});

test('the PDF renders', async () => {
  const pdf = await renderStatement(buildRiderStatement([{ _id: 'taxi', trips: 1, earning: 46.12, cash: 54 }]), { name: 'Test', period: periodText({}) });
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
});

test('restaurant: GST on delivery and platform fees stays out of its statement', () => {
  const st = buildRestaurantStatement([
    {
      order: { pricing: { subtotal: 100, tax: 14, deliveryGst: 7, platformFeeGst: 2, deliveryFee: 40, platformFee: 10, total: 164 } },
      settlement: { foodAmount: 100, commission: 10, restaurantPayout: 90 },
    },
  ]);
  assert.equal(amt(by(st, '(A) Order Value'), 'GST Collected'), 5);
  assert.equal(amt(by(st, '(B) Total Fees'), 'GST'), -5);
  assert.equal(st.net, 90);
});
