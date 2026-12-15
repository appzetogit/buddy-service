# Restaurant & Seller app: stop the order ring on accept, keep Print after accept

## 1. Ring must stop the moment the order is accepted
- Start the ring (looping sound / repeating notification) only while the order is **awaiting acceptance**.
- Stop it (and cancel any scheduled repeat / local notification for that order) when ANY of these happen:
  - the user taps Accept or Reject in the app,
  - the app receives `order_status_update` (socket) / push with status `preparing`, `confirmed`-by-seller, `ready`, `picked_up`, `delivered`, `cancelled*`, `rejected` for that order id (it was handled on another device/panel),
  - the order disappears from the "new / awaiting" list after a refresh.
- Do not stop only the "current" popup order: stop the ring for the specific order id, and keep ringing only if another order is still awaiting.
- Restaurant: accept = `PATCH /api/v1/food/restaurant/orders/{orderId}/status` body `{ "orderStatus": "preparing" }`.

## 2. Print / invoice must stay for the whole life of the order
- Show a Print (receipt) button on every order card and on the order detail screen, in every tab: New, Preparing, Ready, Picked up, Delivered, History - not only before accept.
- Restaurant: load the order with `GET /api/v1/food/restaurant/orders/{orderIdOrMongoId}` and print `items`, `pricing.total`, `address`, `note`, `payment`.
- Seller (Marketplace): use the invoice download the app already has (`audience: "seller"`) from the order card.
