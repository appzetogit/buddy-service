/**
 * Net seller earning for a seller-order pricing snapshot.
 * Signed values are allowed (seller coupon can push earnings negative until later orders credit back).
 * Falls back to subtotal only when receivable is missing/non-numeric (legacy rows).
 */
export const resolveSellerReceivable = (pricing = {}) => {
  const raw = pricing?.receivable;
  if (raw !== null && raw !== undefined && raw !== '') {
    const receivable = Number(raw);
    if (Number.isFinite(receivable)) return receivable;
  }
  const subtotal = Number(pricing?.subtotal || 0);
  return Number.isFinite(subtotal) ? subtotal : 0;
};

/**
 * What one seller earns on an order, filling the gaps older SellerOrder rows have.
 * `parent` is the QuickOrder; the order list and the seller invoice must agree, so both use this.
 */
export const resolveSellerEarnings = (pricing, parentPricing) => {
  // Packing fee is seller-owned. For legacy SellerOrder rows that don't have packingFee stored,
  // allocate from the parent QuickOrder's aggregated pricing.packagingFee.
  const parentPackingFee = Number(parentPricing?.packagingFee || 0);
  const parentSubtotal = Number(parentPricing?.subtotal || 0);
  const sellerSubtotal = Number(pricing?.subtotal || 0);

  const allocatedPackingFee =
    parentSubtotal > 0
      ? Number(((parentPackingFee * sellerSubtotal) / parentSubtotal).toFixed(2))
      : parentPackingFee;

  const packingFeeStored = Number(pricing?.packingFee || 0);
  const packingFee = packingFeeStored > 0 ? packingFeeStored : allocatedPackingFee;

  const receivableStored = resolveSellerReceivable(pricing);

  let productEarnings;
  if (
    pricing?.productEarnings !== null &&
    pricing?.productEarnings !== undefined &&
    pricing?.productEarnings !== '' &&
    Number.isFinite(Number(pricing.productEarnings))
  ) {
    // Prefer stored product earnings (may be negative after seller coupon).
    productEarnings = Number(pricing.productEarnings);
  } else if (packingFeeStored > 0) {
    productEarnings = Number(receivableStored - packingFee);
  } else {
    // Legacy rows: receivable stored is product earnings only.
    productEarnings = Number(receivableStored);
  }

  const couponDiscountStored = Number(pricing?.couponDiscount || 0);
  const couponDiscount =
    couponDiscountStored > 0
      ? couponDiscountStored
      : Math.max(
          0,
          Number(
            (sellerSubtotal - Number(pricing?.commission || 0) - productEarnings).toFixed(2),
          ),
        );

  return { packingFee, productEarnings, couponDiscount, receivable: productEarnings + packingFee };
};
