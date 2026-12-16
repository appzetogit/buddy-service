# Preparation time per order — Flutter guide

Base URL: `/api/v1`. All times are minutes.

## Restaurant app

### 1. Choose the time while accepting

Show a `−  20 min  +` stepper on the new-order screen, starting at the order's `prepMinutes` (15 if missing), between 1 and 120.

```
PATCH /food/restaurant/orders/{orderId}/status
{ "orderStatus": "preparing", "packingMinutes": 25 }
```

`packingMinutes` is a whole number. If it is more than the restaurant's usual time, the customer's delivery time moves out by the difference.

### 2. Add time while preparing

Show `+5  +10  +15` on every order card and on order details while this restaurant's status is `confirmed` or `preparing`. Hide them for scheduled, ready, picked up, delivered and cancelled orders.

```
POST /food/restaurant/orders/{orderId}/prep-time
{ "addMinutes": 10 }
```

- `addMinutes`: whole number, 1 to 30.
- At most 60 added minutes per order per restaurant.

Success:

```json
{
  "success": true,
  "message": "Preparation time updated",
  "data": {
    "orderId": "…",
    "addedMinutes": 10,
    "totalExtraMinutes": 10,
    "remainingExtraMinutes": 50,
    "prepDueAt": "2026-12-16T10:30:00.000Z",
    "delayMinutes": 10,
    "estimatedTime": 40,
    "deliveryTime": "35-45 mins"
  }
}
```

Errors are `400` with a `message` (limit reached, order already ready, "please try again"). Show the message as it is. Disable the buttons while the request runs, and do **not** retry automatically: each call adds time again.

### 3. Countdown

Count down to `prepDueAt` from the order (`min left`, then `Late by N min`). Take the new value from the response, the socket event or a refetch. If the kitchen was already late, the added minutes count from now.

`prepExtraMinutes` on the order is the total added so far.

## Socket event (all apps)

It arrives on the existing `order_status_update` event, with `type: "prep_time_update"`. The order status does **not** change, so do not play the ring, or show "order accepted" again.

| Field | Meaning |
|---|---|
| `orderId`, `orderMongoId` | the order |
| `addedMinutes` | minutes the kitchen added |
| `delayMinutes` | how much later the whole order is now |
| `estimatedTime`, `deliveryTime` | new customer promise |
| `prepDueAt` | new food-ready time |
| `title`, `message` | ready-to-show text |

## Customer app

- On the event (or a refetch), replace `estimatedTime`, `estimatedDeliveryTime` and `deliveryTime`, then recompute "Arriving in N mins". `estimatedTime` carries the new value; use it for both time fields.
- `order_status_update` after accept also carries `estimatedTime` and `deliveryTime`.
- A push notification is sent only when the delivery time really moved (`delayMinutes > 0`). In a multi-restaurant order, a faster restaurant adding time may not move it.

## Delivery app

Show the `message` (for example "Your order will take about 10 more minutes") and refresh the order. The assigned rider also gets a push.
