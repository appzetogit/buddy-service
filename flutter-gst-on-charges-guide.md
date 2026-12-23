# GST on delivery / platform / packaging / handling — Flutter guide

Admin can now put GST on every platform charge, not only on the food / products.
**All GST is added on top (excluded)** and the customer sees it as **one "GST" line**.
Nothing changes until the admin sets a rate: with no rate set, every bill is exactly what it was.

## What the admin sets

| App | Where (admin panel) | Rates |
|---|---|---|
| Food | Food → Delivery & Platform Fee → Fees & Charges → *GST on charges* | `gstRate` (food items, as before), `deliveryGstRate`, `platformFeeGstRate`, `packagingGstRate` |
| Marketplace (QC) | Marketplace → Delivery & Platform Fee → Fees & Charges → *GST on charges* | `deliveryGstRate`, `platformFeeGstRate`, `packagingGstRate`, `handlingFeeGstRate` (product GST still comes from Header Categories) |

How it is calculated (per charge): `GST = round(amount the customer pays × rate / 100)`.
A waived charge (free delivery, coupon) has ₹0 amount, so ₹0 GST.

## What the apps must do

**Show `pricing.tax` (Food) / `pricing.gst` (Marketplace) as the GST line.** It already contains everything.
Do **not** add the breakdown fields on top of it — they are only for a "GST details" popup / invoice view.

### Food — `pricing` object (cart preview, place order, order details)
```
tax            // TOTAL GST the customer pays (food + charges)  <- show this
foodTax        // GST on food items
feeGst         // GST on delivery + platform fee + packaging
deliveryGst
platformFeeGst
packagingGst
```
Customer total (already computed by the server, just show `total`):
`foodSubtotal + packagingFee + (deliveryFee − deliveryDiscount) + platformFee + tax − discount + tip`

### Marketplace (QC) — `pricing` object (cart, checkout preview, order details)
```
gst / tax      // TOTAL GST (products + charges)               <- show this
itemGst        // GST on products (Header Category GST)
feeGst         // GST on delivery + platform + packaging + handling
deliveryGst, platformFeeGst, packagingGst, handlingGst
```
`total = subtotal + deliveryFee + platformFee + gst + packagingFee + handlingFee − discount`

### Public settings (only needed if the app estimates a bill offline)
- Food `GET` public fee settings now also returns `deliveryGstRate`, `platformFeeGstRate`, `packagingGstRate` (may be missing/`null` = no GST).
- Marketplace fee settings returns `deliveryGstRate`, `platformFeeGstRate`, `packagingGstRate`, `handlingFeeGstRate` (0 = none).
- Prefer the server `pricing` / checkout-preview response; use these rates only as a fallback estimate.

## Rules to keep in mind
- Old orders have none of the new fields — treat missing as `0`, and keep showing `tax` / `gst`.
- Refunds: a Marketplace return refunds only the **product GST** (`itemGst`); GST on delivery/platform/packaging/handling is not refunded together with the product. For a Food restaurant that is dropped from a multi-restaurant order, the refund includes that restaurant's food GST and packaging GST, not the delivery / platform-fee GST.
- Rider / seller / restaurant apps: payouts do not include the new GST (it is platform-collected tax), so nothing changes there.
