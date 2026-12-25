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
  taxi: [{ key: 'platformFee', label: 'Booking / platform fee' }],
  parcel: [
    { key: 'platformFee', label: 'Booking / platform fee' },
    { key: 'multiPickup', label: 'Extra charge for multiple pickups' },
  ],
};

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
    out[service] = {
      enabled: Boolean(raw.enabled) && charges.length > 0,
      charges,
      maxOrders: Number.isFinite(max) && max > 0 ? max : 0, // 0 = no limit inside the period
    };
  }
  return out;
}

/**
 * What this membership makes free on one bill.
 * `membership` = { benefits, usage }; `charges` = { delivery: 40, platformFee: 5, ... } (customer-side amounts).
 * Returns { waived: {key: amount}, total, limitReached, remaining } — pure, nothing is saved here.
 */
export function computeWaiver(membership, service, charges = {}) {
  const b = membership?.benefits?.[service];
  if (!b || !b.enabled) return { waived: {}, total: 0, limitReached: false, remaining: null };
  const used = Number(membership?.usage?.[service]) || 0;
  const max = Number(b.maxOrders) || 0;
  if (max > 0 && used >= max) return { waived: {}, total: 0, limitReached: true, remaining: 0 };
  const waived = {};
  let total = 0;
  for (const key of b.charges) {
    const amount = Math.round((Number(charges[key]) || 0) * 100) / 100;
    if (amount > 0) {
      waived[key] = amount;
      total += amount;
    }
  }
  return { waived, total: Math.round(total * 100) / 100, limitReached: false, remaining: max > 0 ? max - used : null };
}
