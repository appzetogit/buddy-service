# Sooper Buddy Premium Membership — Flutter guide

One membership works in **Food, Marketplace (QC), Taxi and Parcel** (same customer account). Admin makes Basic / Silver / Gold plans, ticks which charges become free per service, and how many orders get the benefit during the plan period. The platform (admin) bears every waived charge; riders, drivers, restaurants and sellers are paid exactly as before.

Base URL: `/api/v1`. All customer calls need the normal customer `Authorization: Bearer <token>`.

## 1. Plans the customer can buy
`GET /membership/plans`
```json
{ "success": true, "data": { "plans": [ {
  "_id": "…", "name": "Buddy Gold", "tier": "gold", "description": "…",
  "price": 199, "durationValue": 1, "durationUnit": "month", "durationDays": 30,
  "benefits": {
    "food":   { "enabled": true,  "charges": ["delivery","multiStore","platformFee","packaging"], "maxOrders": 10 },
    "quick":  { "enabled": true,  "charges": ["delivery","multiStore","platformFee","handlingFee","packaging"], "maxOrders": 0 },
    "taxi":   { "enabled": true,  "charges": ["platformFee"], "maxOrders": 5 },
    "parcel": { "enabled": false, "charges": ["platformFee","multiPickup"], "maxOrders": 0 }
  } } ] } }
```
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
                "total":55,"limitReached":false,"remaining":7 },
"packagingWaived": 10
```
`deliveryDiscount`, `platformFee` and `total` already include the benefit. Show a line like *"Premium saving −₹55"* using `membership.total`. `packagingFee` still shows the original packaging; subtract `packagingWaived` for what the customer pays. If the plan limit is used up: `membership.limitReached = true` and `total = 0` (show "Premium free orders used up"). `membership` is `null` when the customer has no plan for Food.
The placed order stores the same object in `order.pricing.membership`.

### Marketplace (QC) — preview / order `pricing`
Same two fields: `pricing.membership`, `pricing.packagingWaived`. `deliveryFee`, `platformFee`, `handlingFee` are already reduced; multi-store/split-order delivery charge is inside `deliveryFee` and is waived only if the plan ticks "Delivery" or "Multi-store". Customer pays `total` as before.

### Taxi ride / Parcel
The fare the app sends is NOT changed. If the plan makes the **booking / platform fee** free, the ride gets
`ride.membership = { planName, tier, waived:{platformFee:9}, total:9, creditedAt:null }`
(also inside the realtime ride object), and the fee is **returned to the customer's wallet when the trip completes** (`creditedAt` is then set; wallet title: "Membership: booking fee returned"). Show: *"Premium: ₹9 booking fee will be added to your wallet after the ride"*. Cancelled ride = benefit returned to the plan.
Parcel: admin can now set an **extra charge per additional pickup** (Taxi admin > Transport ride settings > Parcel). It is already inside the quoted/booked parcel fare (`/deliveries/quote` returns `extraPickupCharge`). If the plan ticks "multiPickup", that amount is returned to the wallet after delivery together with the booking fee (`ride.membership.waived.multiPickup`).

## 5. Suggested screens
* Profile → **Sooper Buddy Premium** (plans, buy button, current plan with "x free orders left", validity, savings).
* Checkout summary line for Food / Marketplace; ride/parcel confirmation note for Taxi.
* "Where I used it" list from `usageLogs`.

## 6. Errors
`{ "success": false, "message": "…" }` with HTTP 400 (bad input / payment mismatch), 404 (plan/purchase not found), 409 (already has an active membership).
