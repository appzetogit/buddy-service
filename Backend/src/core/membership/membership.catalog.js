/**
 * Membership rules that need no database: which charges a plan can waive per service,
 * how long a plan lasts, and how much of a bill a membership makes free.
 */
export const SERVICES = ['food', 'quick', 'taxi', 'parcel'];

// Charges the admin can tick per service. `label` is shown in the admin plan form.
export const CHARGE_CATALOG = {
  food: [
    { key: 'delivery', label: 'Delivery fee (incl. speed / peak-hour charge)' },
    { key: 'multiStore', label: 'Multi-restaurant / split-order delivery charge' },
    { key: 'platformFee', label: 'Platform fee' },
    { key: 'packaging', label: 'Packaging fee' },
  ],
  quick: [
    { key: 'delivery', label: 'Delivery fee' },
    { key: 'multiStore', label: 'Multi-store / split-order delivery charge' },
    { key: 'platformFee', label: 'Platform fee' },
    { key: 'handlingFee', label: 'Handling fee' },
    { key: 'packaging', label: 'Packaging fee' },
  ],
  taxi: [
    { key: 'platformFee', label: 'Booking / platform fee' },
    { key: 'fareDiscount', label: 'Cashback on the ride fare' },
  ],
  parcel: [
    { key: 'platformFee', label: 'Booking / platform fee' },
    { key: 'multiPickup', label: 'Extra charge for multiple pickups' },
    { key: 'fareDiscount', label: 'Cashback on the parcel fare' },
  ],
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const positive = (n) => Math.max(0, round2(n));

export const TIERS = ['basic', 'silver', 'gold'];
export const DURATION_UNITS = { day: 1, week: 7, month: 30 };

export const durationDays = (value, unit) => {
  const v = Math.floor(Number(value));
  const mult = DURATION_UNITS[unit];
  return Number.isFinite(v) && v > 0 && mult ? v * mult : 0;
};

/** Cleans what the admin sent for one plan's benefits; unknown services / charges are dropped. */
export function normalizeBenefits(input = {}) {
  const out = {};
  for (const service of SERVICES) {
    const raw = input?.[service] || {};
    const allowed = CHARGE_CATALOG[service].map((c) => c.key);
    const charges = [...new Set((Array.isArray(raw.charges) ? raw.charges : []).filter((k) => allowed.includes(k)))];
    const max = Math.floor(Number(raw.maxOrders));
    const distanceLimit = charges.includes('delivery') && positive(raw.freeKm) > 0;
    const cashback = charges.includes('fareDiscount');
    out[service] = {
      enabled: Boolean(raw.enabled) && charges.length > 0,
      charges,
      maxOrders: Number.isFinite(max) && max > 0 ? max : 0, // 0 = no limit inside the period
      // Free delivery up to freeKm, then perKm rupees for each km after it. freeKm 0 = free at any distance.
      freeKm: distanceLimit ? positive(raw.freeKm) : 0,
      perKm: distanceLimit ? positive(raw.perKm) : 0,
      // Taxi / parcel: percent of the fare returned to the wallet, never more than discountMax rupees.
      discountPercent: cashback ? Math.min(100, positive(raw.discountPercent)) : 0,
      discountMax: cashback ? positive(raw.discountMax) : 0,
    };
  }
  return out;
}

/** The first mistake in the plan's distance / cashback numbers, or ''. */
export function benefitsError(benefits) {
  const label = { food: 'Food', quick: 'Marketplace', taxi: 'Taxi', parcel: 'Parcel' };
  for (const service of SERVICES) {
    const b = benefits[service];
    if (b.freeKm > 0 && !(b.perKm > 0)) return `${label[service]}: enter the charge per km after ${b.freeKm} km`;
    if (b.charges.includes('fareDiscount') && !(b.discountPercent > 0 && b.discountMax > 0)) {
      return `${label[service]}: enter the cashback % and its maximum in rupees`;
    }
  }
  return '';
}

/**
 * Delivery for a member of a distance-limited plan. The member pays only the km after freeKm, and never
 * more than the normal fee. null when the plan has no distance limit.
 */
function deliveryRuleFor(b, normalFee, distanceKm) {
  if (!(b.freeKm > 0) || !(normalFee > 0)) return null;
  const km = round2(distanceKm);
  const extraKm = Math.max(0, round2(km - b.freeKm));
  return { freeKm: b.freeKm, perKm: b.perKm, distanceKm: km, extraKm, extraCharge: Math.min(normalFee, Math.round(extraKm * b.perKm)) };
}

/**
 * What this membership makes free on one bill.
 * `membership` = { benefits, usage }; `charges` = { delivery: 40, platformFee: 5, ... } (customer-side amounts).
 * `distanceKm` = the order's delivery distance; charges.fareDiscount = the fare the cashback is counted on.
 * Returns { waived: {key: amount}, total, limitReached, remaining } — pure, nothing is saved here.
 */
export function computeWaiver(membership, service, charges = {}, { distanceKm = 0 } = {}) {
  const b = membership?.benefits?.[service];
  if (!b || !b.enabled) return { waived: {}, total: 0, limitReached: false, remaining: null };
  const used = Number(membership?.usage?.[service]) || 0;
  const max = Number(b.maxOrders) || 0;
  if (max > 0 && used >= max) return { waived: {}, total: 0, limitReached: true, remaining: 0 };
  const waived = {};
  let total = 0;
  const deliveryRule = b.charges.includes('delivery') ? deliveryRuleFor(b, round2(charges.delivery), distanceKm) : null;
  for (const key of b.charges) {
    let amount = round2(charges[key]);
    if (key === 'delivery' && deliveryRule) amount = round2(amount - deliveryRule.extraCharge);
    if (key === 'fareDiscount') amount = Math.min(Math.round((amount * b.discountPercent) / 100), b.discountMax);
    if (amount > 0) {
      waived[key] = amount;
      total += amount;
    }
  }
  return { waived, total: Math.round(total * 100) / 100, limitReached: false, remaining: max > 0 ? max - used : null, ...(deliveryRule ? { deliveryRule } : {}) };
}
