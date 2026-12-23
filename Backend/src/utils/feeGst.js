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
