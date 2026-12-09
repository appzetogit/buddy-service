# Flutter: "All drivers busy" queue (Food + Marketplace)

Customer app only. The driver app needs **no change**.

## What changed

1. At checkout, if no driver is free near the restaurant/store, the customer is told so and can **place the order anyway**. The order waits in a queue and the first driver who becomes free gets it.
2. The "no driver found, order cancelled" time is now set by the admin (Food: Delivery & Platform Fee > Partner Settings tab; Marketplace: Fee Settings > Rider Search). This is admin web only, no Flutter change. A queued order waits up to the admin's *queue minutes* (default 60).
3. If nobody takes it in time the order is cancelled and refunded, exactly like the existing "no driver found" cancel.

## 1. Check before placing the order

Call it right before the final place-order call (skip it for scheduled orders and pickup).

| App | Request |
|---|---|
| Food | `GET /food/orders/rider-availability?restaurantId=<id>` (user token) |
| Marketplace | `GET /quick-commerce/rider-availability?sellerId=<id>` (same auth/session headers as the other quick calls) |

Response:

```json
{ "success": true, "data": { "available": false, "queueEnabled": true, "queueMaxMinutes": 60 } }
```
Marketplace returns the same object under `result` instead of `data`.

- `available: true` -> place the order as before.
- `available: false` **and** `queueEnabled: true` -> show the dialog below.
- `available: false` **and** `queueEnabled: false` -> place the order as before (normal driver search).
- If the call fails or times out, place the order as before. Never block checkout on it.

### Dialog text (same as the web app)

> **All drivers are busy right now**
> Place the order anyway and we will keep it in the queue. The first driver who is free will take it (we wait up to `{queueMaxMinutes}` minutes; if nobody is free the order is cancelled and refunded).
> [Not now] [Place order & wait]

"Not now" returns to checkout without placing anything.

## 2. Place the order with the wait flag

On "Place order & wait", call the normal place-order API with one extra field:

```json
{ "...": "everything you send today", "waitForDriver": true }
```

- Food: `POST /food/orders`
- Marketplace: `POST /quick-commerce/orders`
- Works for COD, wallet and online payment (for online payment the flag is kept with the checkout and applied when the payment verifies). Do not send it for scheduled orders; the server ignores it there.
- Send it only after the customer pressed "Place order & wait". Without it the order behaves as today.
- If the admin turned the queue off, the server ignores the flag.

## 3. Order screen

Nothing new is required: the order keeps showing "Finding a delivery partner". Optional: the order JSON has `dispatch.queuedForDriver: true`; you can show "Waiting for a free driver" instead.

When the wait ends without a driver, the order status becomes cancelled with the usual "no driver found" reason and the money goes back as today. Keep your existing cancelled-order handling.

## Edge cases

| Case | Result |
|---|---|
| A driver was free after all | The order is assigned normally; the longer wait time simply is not used. |
| Customer cancels while waiting | Existing cancel rules apply, unchanged. |
| Restaurant/store not accepted yet | Same as today; the wait time counts from when the driver search starts. |
| Admin changes minutes | Applies to the next check (up to 15 seconds cache); running orders use the new value. |
