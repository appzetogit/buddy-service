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
/** A line worth showing even at zero. */
const main = (label, amount, info) => ({ ...line(label, amount, info), main: true });

/** A section's amount is always the sum of its lines, so the two can never disagree. */
export function section(title, lines, info = '') {
  const amount = money(lines.reduce((s, l) => s + l.amount, 0)) + 0;
  return {
    title,
    amount,
    info,
    lines: lines.filter((l) => l.main || l.amount !== 0).map(({ main: _, ...l }) => l),
  };
}

/** Letters the sections that make up the earning and appends the ones shown only for reference. */
function assemble({ orders, parts, others, ...rest }) {
  const lettered = parts
    .filter((p) => p.lines.length)
    .map((p, i) => ({ ...p, title: `(${String.fromCharCode(65 + i)}) ${p.title}`, inNet: true }));
  return {
    ...rest,
    orders,
    net: money(lettered.reduce((s, p) => s + p.amount, 0)) + 0,
    netLabel: `Net earning (${lettered.map((_, i) => String.fromCharCode(65 + i)).join(' + ')})`,
    sections: [...lettered, ...others.map((o) => ({ ...o, inNet: false }))],
  };
}

const withdrawalSection = (rows) =>
  section(
    'Withdrawals',
    [
      main('Paid to you', sumWithdrawals(rows, ['approved', 'processed'])),
      line('Waiting for approval', sumWithdrawals(rows, ['pending'])),
    ],
    'Money you asked to withdraw in this period. It does not change your earning.',
  );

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
  const extra = c.total - (c.items + c.packaging + c.tax + c.delivery + c.platform - c.discount);
  const buddyDiscount = c.discount - s.coupon;
  const otherShops = c.items + c.packaging - s.food - s.packaging;
  const expected = s.food + s.packaging - s.commission - s.coupon;
  return assemble({
    orders: rows.length,
    parts: [
      section(
        'Total Customer Paid',
        [
          main('Item Total', c.items, 'Menu price of all items in delivered orders.'),
          main('Vendor Discounts (Coupon based)', -s.coupon, 'Discounts from coupons you created. You bear these.'),
          line('Buddy Discounts', -buddyDiscount, 'Discounts given by Buddy. They are added back to you below.'),
          line('Packaging Charges', c.packaging, 'Packaging charges paid by the customer.'),
          main('GST Collected', c.tax, 'GST charged to the customer on the order.'),
          line('Delivery Fee', c.delivery, 'Delivery fee paid by the customer.'),
          line('Platform Fee', c.platform, 'Platform fee paid by the customer.'),
          line('Tip & Other Charges', extra, 'Anything else on the customer bill, such as a tip.'),
        ],
        'The full amount on the bills of your delivered orders.',
      ),
      section(
        'Total Fees',
        [
          main('Commission', -s.commission, 'Buddy commission on your food sales.'),
          main('GST', -c.tax, 'Collected from the customer on the order. It is not part of your payout.'),
          line('Delivery Fee', -c.delivery, 'Goes to delivery, not to the restaurant.'),
          line('Platform Fee', -c.platform, 'Kept by Buddy.'),
          line('Tip & Other Charges', -extra, 'Not part of the restaurant share.'),
        ],
        'The part of the customer payment that does not come to you.',
      ),
      section('Adjustments', [
        line('Discounts paid by Buddy', buddyDiscount, 'You still get the full price for these.'),
        line('Items of other restaurants', -otherShops, 'From orders shared with other restaurants.'),
        // Keeps the parts equal to the real payout for orders settled under older rules.
        line('Other adjustments', s.payout - expected, 'Difference settled on older orders.'),
      ]),
    ],
    others: [withdrawalSection(withdrawals)],
  });
}

const KINDS = [['food', 'Food'], ['quick', 'Marketplace'], ['taxi', 'Taxi'], ['parcel', 'Parcel']];

/** @param byKind `{ _id: kind, trips, earning, cash }` per service. @param bonuses bonus transactions. */
export function buildRiderStatement(byKind, bonuses = [], deposits = [], withdrawals = []) {
  const of = (kind) => byKind.filter((t) => t._id === kind);
  const sum = (list, key) => list.reduce((s, x) => s + num(x[key]), 0);
  const isGig = (b) => String(b.reference || '').startsWith('Gig extra');
  return assemble({
    orders: sum(byKind, 'trips'),
    parts: [
      section(
        'Trip Earnings',
        KINDS.map(([k, label]) => main(`${label} (${sum(of(k), 'trips')})`, sum(of(k), 'earning'), 'Number of completed trips in brackets.')),
        'What you earned on completed trips.',
      ),
      section(
        'Extra Earnings',
        [
          main('Gig Extra', sum(bonuses.filter(isGig), 'amount'), 'Extra per order in the gig slots you booked.'),
          main('Bonus & Incentives', sum(bonuses.filter((b) => !isGig(b)), 'amount'), 'Bonus and incentives added by Buddy.'),
        ],
        'Paid on top of your trip earnings.',
      ),
    ],
    others: [
      section(
        'Cash Collected from Customers',
        KINDS.map(([k, label]) => line(label, sum(of(k), 'cash'))),
        'Cash you took on orders and rides. It is deposited back and is not your earning.',
      ),
      section('Cash Deposited', [line('Deposited', sum(deposits, 'amount'))], 'Cash you handed back to Buddy.'),
      withdrawalSection(withdrawals),
    ],
  });
}
