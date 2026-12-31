/** GST the admin can put on each platform charge. Every rate is added ON TOP of the charge (excluded). */
export const FEE_GST_FIELDS = ['deliveryGstRate', 'platformFeeGstRate', 'packagingGstRate', 'handlingFeeGstRate'];

const pct = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 100) : 0;
};
const gstOn = (amount, rate) => {
  const a = Number(amount);
  const r = pct(rate);
  return Number.isFinite(a) && a > 0 && r > 0 ? Math.round(a * (r / 100)) : 0;
};

/** A restaurant or seller charges GST on its goods (and packaging) only once it has a valid GST number. */
export const isGstin = (value) => /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(String(value || '').trim().toUpperCase());

/**
 * Splits GST over the restaurants of an order: `amounts` = taxable rupees per restaurant (0 = no GST).
 * The parts always add up to the rounded GST on the whole.
 */
export const splitGst = (amounts, rate) => {
  let sum = 0;
  return amounts.map((amount) => {
    const before = gstOn(sum, rate);
    sum += amount;
    return gstOn(sum, rate) - before;
  });
};

/** Rounds each part so that they add up to the rounded total. */
export const roundParts = (values) => {
  let sum = 0;
  return values.map((value) => {
    const before = Math.round(sum);
    sum += value;
    return Math.round(sum) - before;
  });
};

/** GST collected on one seller's products and packaging. Orders from before it was saved per seller use its share of the items. */
export const sellerGst = (pricing = {}, sellerId, sellerSubtotal = 0) => {
  const saved = (Array.isArray(pricing.sellerGst) ? pricing.sellerGst : []).find((g) => String(g?.sellerId || '') === String(sellerId || ''));
  if (saved) return saved.itemGst + saved.packagingGst;
  const n = (v) => Number(v) || 0;
  const whole = Math.max(0, n(pricing.tax) - n(pricing.feeGst)) + n(pricing.packagingGst);
  const share = n(pricing.subtotal) > 0 ? Math.min(1, n(sellerSubtotal) / n(pricing.subtotal)) : 1;
  return Math.round(whole * share * 100) / 100;
};

/** GST collected on one restaurant's food and packaging. Orders from before the split was saved use its share of the food. */
export const restaurantGst = (pricing = {}, restaurantId) => {
  const groups = Array.isArray(pricing.restaurantGroups) ? pricing.restaurantGroups : [];
  const group = groups.find((g) => String(g?.restaurantId || '') === String(restaurantId || ''));
  if (group?.foodGst !== undefined) return group.foodGst + group.packagingGst;
  const n = (v) => Number(v) || 0;
  const whole = Math.max(0, n(pricing.tax) - n(pricing.deliveryGst) - n(pricing.platformFeeGst));
  const food = groups.reduce((s, g) => s + n(g.subtotal), 0);
  return group && groups.length > 1 && food > 0 ? Math.round((whole * n(group.subtotal) * 100) / food) / 100 : whole;
};

/**
 * amounts: what the customer actually pays for each charge (after waivers/coupons).
 * rates:   the admin's GST % for that charge (undefined = 0).
 */
export const computeFeeGst = (amounts = {}, rates = {}) => {
  const deliveryGst = gstOn(amounts.delivery, rates.delivery);
  const platformFeeGst = gstOn(amounts.platform, rates.platform);
  const packagingGst = gstOn(amounts.packaging, rates.packaging);
  const handlingGst = gstOn(amounts.handling, rates.handling);
  return { deliveryGst, platformFeeGst, packagingGst, handlingGst, feeGst: deliveryGst + platformFeeGst + packagingGst + handlingGst };
};
