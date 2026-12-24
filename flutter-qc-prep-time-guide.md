# Marketplace (QC) "More time" — Flutter guide

A seller who has **accepted** an order and has **not yet marked it ready** can ask for more preparation time.
The customer's promised time moves by the same amount and everyone is told live. Food has the same feature
for restaurants; this is the Marketplace version.

## Rules
- Seller app only, after the shop accepted (status `confirmed` / `packed`), before `ready_for_pickup`.
- One tap adds **1–30** minutes (the web panel shows +5 / +10 / +15). One store can add at most **60** minutes in total per order.
- Several stores on one order: each store has its own total; the order uses the **largest** one, so a faster store adding time does not delay the customer.
- Not allowed once the order is ready, picked up, delivered or cancelled (HTTP 4xx with a message to show as a toast).

## 1. Seller app — call
`POST /api/v1/quick-commerce/seller/orders/{orderId}/prep-time`  (same base/auth as the other `/seller/orders/...` calls; `orderId` = the order's public id or the seller-order id)

Body: `{ "addMinutes": 10 }`

Response `result`:
```json
{ "orderId": "QC...", "addedMinutes": 10, "totalExtraMinutes": 10, "remainingExtraMinutes": 50,
  "delayMinutes": 10, "estimatedTime": 30, "deliveryTime": "30 mins" }
```
`delayMinutes` is how much the customer's time actually moved (0 when another store is the slower one).

UI: three small buttons (+5m, +10m, +15m) on the order card / detail while the order is accepted and not ready; disable a button when it would pass the 60 limit; show "+N min added" from `totalExtraMinutes`.

`GET /seller/orders` rows now carry `prepExtraMinutes` (this store's total) — read it to show the "+N min added" label after a reload.

## 2. Live updates (all apps)
Every change emits `order_status_update` / `order:status:update` (same event as any status change) with the existing fields plus:
```
estimatedTime        // minutes, already shifted
deliveryTime         // label, e.g. "30 mins"
prepExtraMinutes     // largest extra of any store
message              // "Your order will take about 10 more minutes."
```
`orderStatus` is **unchanged** — do not treat this event as a status change; just refresh the time.
- **Customer app:** update the ETA from `estimatedTime` / `deliveryTime` (also returned by the order API: `prepExtraMinutes`). A push `type: "prep_time_update"` (`addedMinutes`, `delayMinutes`) is sent when the time really moved.
- **Rider app:** same push/event; show "Store needs ~N more minutes" on the pickup screen if you have a pickup timer.
- **Admin:** same event; nothing to add.

## 3. Check list
1. Accept an order, tap +10m: toast, "+10 min added", customer ETA +10.
2. Tap +30m twice: second fails once the 60 total is reached.
3. Mark ready, then try +5m: rejected.
4. Two-store order: faster store +10m → customer ETA unchanged; slower store +10m → ETA +10.
