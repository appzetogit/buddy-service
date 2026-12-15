/**
 * Billing statement shown in the restaurant and rider apps: totals for a date range, each with the
 * lines it is made of. The apps draw whatever sections come back, so a new charge only needs a line here.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` (Indian calendar day) -> its first / last instant, whatever timezone the server runs in. */
export const istDayStart = (day) => parseDay(day, 'T00:00:00.000+05:30');
export const istDayEnd = (day) => parseDay(day, 'T23:59:59.999+05:30');

function parseDay(day, time) {
  const s = String(day || '').trim().slice(0, 10);
  if (!DAY.test(s)) return null;
  const d = new Date(`${s}${time}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Mongo condition for `startDate` / `endDate`; null when neither is given (= since the beginning). */
export function istRange(query = {}) {
  const start = istDayStart(query.startDate);
  const end = istDayEnd(query.endDate);
  if (!start && !end) return null;
  return { ...(start ? { $gte: start } : {}), ...(end ? { $lte: end } : {}) };
}

export const money = (v) => Math.round((Number(v) || 0) * 100) / 100;
const num = (v) => Number(v) || 0;
export const line = (label, amount, info = '') => ({ label, amount: money(amount) + 0, info });

/** A section's amount is always the sum of its lines, so the two can never disagree. */
export function section(title, lines, info = '') {
  const amount = money(lines.reduce((s, l) => s + l.amount, 0));
  return { title, amount, info, lines: lines.filter((l) => l.amount !== 0) };
}

export const sumWithdrawals = (rows, status) =>
  (rows || []).filter((w) => status.includes(String(w.status).toLowerCase())).reduce((s, w) => s + num(w.amount), 0);

/**
 * @param rows one per delivered order: `{ order, settlement }`, `settlement` being this restaurant's row
 *   `{ foodAmount, packagingFee, commission, couponDiscount, restaurantPayout }`.
 */
export function buildRestaurantStatement(rows, withdrawals = []) {
  const s = { food: 0, packaging: 0, commission: 0, coupon: 0, payout: 0 };
  const c = { items: 0, packaging: 0, tax: 0, delivery: 0, platform: 0, discount: 0, total: 0 };
  for (const { order, settlement } of rows) {
    s.food += num(settlement.foodAmount);
    s.packaging += num(settlement.packagingFee);
    s.commission += num(settlement.commission);
    s.coupon += num(settlement.couponDiscount);
    s.payout += num(settlement.restaurantPayout);
    const p = order.pricing || {};
    c.items += num(p.subtotal);
    c.packaging += num(p.packagingFee);
    c.tax += num(p.tax);
    c.delivery += Math.max(0, num(p.deliveryFee) - num(p.deliveryDiscount));
    c.platform += num(p.platformFee);
    c.discount += num(p.discount);
    c.total += num(p.total);
  }
  const itemised = c.items + c.packaging + c.tax + c.delivery + c.platform - c.discount;
  return {
    orders: rows.length,
    net: money(s.payout),
    netLabel: 'Your earning',
    sections: [
      section('Your sales', [line('Food items', s.food), line('Packaging charges', s.packaging)]),
      section('Deductions', [
        line('Commission', -s.commission, 'Platform commission on your food sales.'),
        line('Your coupon discounts', -s.coupon, 'Discounts from coupons you created.'),
        // Keeps sales + deductions = earning for old orders settled under other rules.
        line('Other adjustments', s.payout - (s.food + s.packaging - s.commission - s.coupon)),
      ]),
      section(
        'Total customer paid',
        [
          line('Item total', c.items),
          line('Discounts', -c.discount),
          line('Packaging charges', c.packaging),
          line('GST', c.tax),
          line('Delivery fee', c.delivery),
          line('Platform fee', c.platform),
          line('Tip & other charges', c.total - itemised),
        ],
        'The full bill customers paid. GST, delivery and platform charges are not part of your earning.',
      ),
      section('Withdrawals', [
        line('Paid to you', sumWithdrawals(withdrawals, ['approved', 'processed'])),
        line('Waiting for approval', sumWithdrawals(withdrawals, ['pending'])),
      ]),
    ],
  };
}

const KINDS = [['food', 'Food'], ['quick', 'Marketplace'], ['taxi', 'Taxi'], ['parcel', 'Parcel']];

/** @param byKind `{ _id: kind, trips, earning, cash }` per service. @param bonuses bonus transactions. */
export function buildRiderStatement(byKind, bonuses = [], deposits = [], withdrawals = []) {
  const of = (kind) => byKind.filter((t) => t._id === kind);
  const sum = (list, key) => list.reduce((s, x) => s + num(x[key]), 0);
  const isGig = (b) => String(b.reference || '').startsWith('Gig extra');
  const tripSection = section(
    'Trip earnings',
    KINDS.map(([k, label]) => line(`${label} (${sum(of(k), 'trips')})`, sum(of(k), 'earning'))),
  );
  const extraSection = section('Extra earnings', [
    line('Gig extra', sum(bonuses.filter(isGig), 'amount')),
    line('Bonus & incentives', sum(bonuses.filter((b) => !isGig(b)), 'amount')),
  ]);
  return {
    orders: sum(byKind, 'trips'),
    net: money(tripSection.amount + extraSection.amount),
    netLabel: 'Your earning',
    sections: [
      tripSection,
      extraSection,
      section(
        'Cash collected from customers',
        KINDS.map(([k, label]) => line(label, sum(of(k), 'cash'))),
        'Cash you took on orders and rides. It is deposited back and is not your earning.',
      ),
      section('Cash deposited', [line('Deposited', sum(deposits, 'amount'))]),
      section('Withdrawals', [
        line('Paid to you', sumWithdrawals(withdrawals, ['approved', 'processed'])),
        line('Waiting for approval', sumWithdrawals(withdrawals, ['pending'])),
      ]),
    ],
  };
}
