# Sooper Buddy Premium Membership — Flutter guide

One membership works in **Food, Marketplace (QC), Taxi and Parcel** (same customer account). Admin makes Basic / Silver / Gold plans, ticks which charges become free per service, and how many orders get the benefit during the plan period. The platform (admin) bears every waived charge; riders, drivers, restaurants and sellers are paid exactly as before.

## New on 31 Dec 2026 (read this first if membership is already built)

Bills are still calculated by the server, so nothing breaks without an app update. Until the app is updated, only the wording can be wrong: it may say "free delivery" when delivery is free only up to a distance.

1. **Food and Marketplace:** the admin can limit free delivery by distance: free up to `freeKm`, then `perKm` rupees for each km after it.
2. **Taxi and Parcel:** new benefit `fareDiscount`: a percent of the fare returned to the wallet after the trip, up to a maximum.
3. **To change in the app:** the plan text (section 1), the bill note (section 4), the wallet text for rides (section 4, Taxi).

| Plan: free up to 4 km, then ₹10 per km. Normal fee ₹80 | Member pays for delivery |
|---|---|
| 3.2 km | ₹0 |
| 4 km | ₹0 |
| 6 km | 2 km × ₹10 = ₹20 |
| 15 km | 11 km × ₹10 = ₹110, but the normal fee is ₹80, so ₹80 |

A member never pays more than the normal delivery fee.

Base URL: `/api/v1`. All customer calls need the normal customer `Authorization: Bearer <token>`.

## 1. Plans the customer can buy
`GET /membership/plans`
```json
{ "success": true, "data": { "plans": [ {
  "_id": "…", "name": "Buddy Gold", "tier": "gold", "description": "…",
  "price": 199, "durationValue": 1, "durationUnit": "month", "durationDays": 30,
  "benefits": {
    "food":   { "enabled": true,  "charges": ["delivery","multiStore","platformFee","packaging"], "maxOrders": 10, "freeKm": 4, "perKm": 10 },
    "quick":  { "enabled": true,  "charges": ["delivery","multiStore","platformFee","handlingFee","packaging"], "maxOrders": 0, "freeKm": 0, "perKm": 0 },
    "taxi":   { "enabled": true,  "charges": ["platformFee","fareDiscount"], "maxOrders": 5, "discountPercent": 10, "discountMax": 30 },
    "parcel": { "enabled": false, "charges": ["platformFee","multiPickup"], "maxOrders": 0 }
  } } ] } }
```
How to word a benefit (do the same for `active.plan.benefits`):

| In `charges` | Numbers | Show |
|---|---|---|
| `delivery` | `freeKm` more than 0 | "Free delivery up to 4 km, then ₹10 per km" |
| `delivery` | `freeKm` 0 or missing | "Free delivery" (any distance) |
| `fareDiscount` | `discountPercent`, `discountMax` | "10% cashback on the fare, up to ₹30 per trip" |

A customer keeps the benefits of the day they bought the plan. So always word an active plan from `active.plan.benefits`, not from the plan list.

`maxOrders: 0` = unlimited inside the plan period. Plans limited to "selected customers" or to "chosen zones" (Food / Marketplace / Taxi zones; the customer's saved address or last location must be inside) are only returned to matching customers.

## 2. My membership, remaining, history, usage log
`GET /membership/me`
```json
{ "data": {
  "active": { "_id":"…", "plan":{ "name":"…","tier":"gold","benefits":{…} },
              "startsAt":"…", "expiresAt":"…",
              "usage":{"food":2,"quick":0,"taxi":1,"parcel":0},
              "savings":{"food":96,"quick":0,"taxi":9,"parcel":0},
              "remaining":{"food":8,"quick":null,"taxi":4,"parcel":null} },   // null = unlimited
  "history": [ { "plan":{…}, "status":"active|expired", "payment":{"amount":199,"paidAt":"…"} } ],
  "usageLogs": [ { "service":"food","refLabel":"Order #1234","waived":{"delivery":40,"platformFee":5},
                   "totalSaved":45,"status":"used|reverted","createdAt":"…" } ],
  "catalog": { "food":[{"key":"delivery","label":"Delivery fee (incl. speed / peak-hour charge)"}, …] } } }
```
`active` is `null` when the customer has no running membership. A cancelled order gives its free use back (`status: "reverted"`).

## 3. Buying a plan (Razorpay)
1. `POST /membership/purchase` body `{ "planId": "…" }` →
   `{ "data": { "membershipId": "…", "razorpay": { "key": "rzp_…", "orderId": "order_…", "amount": 19900, "currency": "INR" } } }`
   (409 if the customer already has an active membership; 404 if the plan is not available to them.)
2. Open Razorpay checkout with `key`, `orderId`, `amount` (already in paise).
3. On success call `POST /membership/verify` body
   `{ "razorpayOrderId": "…", "razorpayPaymentId": "…", "razorpaySignature": "…" }` → returns the same shape as `GET /membership/me` with `active` filled. Safe to call twice.
4. Payment failed / user closed checkout: nothing to do; the pending purchase is ignored.

## 4. What changes in existing screens (membership is applied by the server — the app only displays)

### Food — `calculate` / checkout pricing response (`pricing`)
New fields: `pricing.membership` and `pricing.packagingWaived`.
```json
"membership": { "membershipId":"…","planName":"Buddy Gold","tier":"gold",
                "waived":{"delivery":40,"platformFee":5,"packaging":10},
                "total":55,"limitReached":false,"remaining":7,
                "deliveryRule":{"freeKm":4,"perKm":10,"distanceKm":6,"extraKm":2,"extraCharge":20} },
"packagingWaived": 10
```
`deliveryDiscount`, `platformFee` and `total` already include the benefit. Show a line like *"Premium saving −₹55"* using `membership.total`. `packagingFee` still shows the original packaging; subtract `packagingWaived` for what the customer pays. If the plan limit is used up: `membership.limitReached = true` and `total = 0` (show "Premium free orders used up"). `membership` is `null` when the customer has no plan for Food.
The placed order stores the same object in `order.pricing.membership`.

`deliveryRule` is there only when the plan has a distance limit. `extraCharge` is what the member pays for delivery on this order (`multiStore` surcharge, if any and not free in the plan, comes on top). Show under the delivery fee:
* `extraCharge` 0: *"Delivery free up to 4 km"*
* `extraCharge` more than 0: *"Delivery free up to 4 km. 2 km extra: ₹20"*

Do not calculate this in the app. Do not show the word "FREE" when `deliveryFee - deliveryDiscount` is more than 0.

### Marketplace (QC) — preview / order `pricing`
Checkout preview: `result.membership` and `result.packagingWaived` (new, at the top level next to `result.deliveryFee`). Placed order: `pricing.membership` and `pricing.packagingWaived`. `deliveryRule` works as in Food. `packagingFee` is the full amount: the customer pays `packagingFee - packagingWaived`. `deliveryFee`, `platformFee`, `handlingFee` are already reduced; multi-store/split-order delivery charge is inside `deliveryFee` and is waived only if the plan ticks "Delivery" or "Multi-store". Customer pays `total` as before.

### Taxi ride / Parcel
The fare the app sends is NOT changed. If the plan makes the **booking / platform fee** free or gives **cashback** (`fareDiscount`), the ride gets
`ride.membership = { planName, tier, waived:{platformFee:9, fareDiscount:20}, total:29, creditedAt:null }`
(also inside the realtime ride object), and `total` is **returned to the customer's wallet when the trip completes** (`creditedAt` is then set; wallet title: "Membership benefit (taxi …)" or "(parcel …)"). Show: *"Premium: ₹29 will be added to your wallet after the ride"* (use `membership.total`). Cashback is counted on the fare at booking, without the booking fee and after any promo code. The customer still pays the full fare, and the driver is paid in full. Cancelled ride = benefit returned to the plan.
Parcel: admin can now set an **extra charge per additional pickup** (Taxi admin > Transport ride settings > Parcel). It is already inside the quoted/booked parcel fare (`/deliveries/quote` returns `extraPickupCharge`). If the plan ticks "multiPickup", that amount is returned to the wallet after delivery together with the booking fee (`ride.membership.waived.multiPickup`).

## 5. Suggested screens
* Profile → **Sooper Buddy Premium** (plans, buy button, current plan with "x free orders left", validity, savings).
* Checkout summary line for Food / Marketplace; ride/parcel confirmation note for Taxi.
* "Where I used it" list from `usageLogs`.

## 6. Test before release
- [ ] Plan card shows "up to 4 km, then ₹10 per km" and the cashback text.
- [ ] Food order inside the free distance: delivery ₹0.
- [ ] Food and Marketplace order beyond it: the note shows the extra km and amount, and the total equals the server's `total`.
- [ ] Customer without a plan: bill unchanged.
- [ ] Taxi ride with cashback: note on booking, wallet credit after the ride.

## 7. Errors
`{ "success": false, "message": "…" }` with HTTP 400 (bad input / payment mismatch), 404 (plan/purchase not found), 409 (already has an active membership).
