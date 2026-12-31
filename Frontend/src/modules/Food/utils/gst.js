/** Same rule as the server (utils/feeGst.js): a restaurant's food / a seller's products have GST only with a valid GST number. */
export const isGstin = (value) => /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(String(value || "").trim().toUpperCase())

/** Name of the bill's GST line (Food or Marketplace pricing): says so when none of it is on the items. */
export const gstLabel = (pricing = {}) =>
  Number(pricing?.feeGst) > 0 && !(Number(pricing.foodTax ?? pricing.itemGst) > 0) && !(Number(pricing.packagingGst) > 0)
    ? `GST (on delivery${Number(pricing.handlingGst) > 0 ? ", platform & handling" : " & platform"} fee)`
    : "GST"
