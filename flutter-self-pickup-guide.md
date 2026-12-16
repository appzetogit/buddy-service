# Flutter: customer self pickup (pickup code)

The customer orders with `fulfillment: "pickup"` and collects the food. No rider is involved.
The **customer holds a 4-digit code**; the restaurant types it in to hand over the order.

## Customer app
- `GET /food/orders/{orderId}` returns `fulfillment` and, once the food is ready, `pickupCode`.
- While `pickupCode` is present, show it large: "Say this code at the restaurant counter".
- Refresh on the `order_status_update` socket event. The code disappears after it is used.
- Do not show rider search, rider map or delivery OTP for a pickup order.

## Restaurant app
Every restaurant order (list, detail, `new_order` event) has `fulfillment`: `"delivery"` or `"pickup"`.

For `"pickup"`:
- Show **CUSTOMER SELF PICKUP** (not "Home Delivery") on the accept screen, order card and detail.
- Hide rider info, "No rider" and "Resend to drivers".
- A new pickup order has `dispatch.status = "not_required"`: show it for accept immediately
  (do not wait for `"accepted"`).
- Accept, preparing and ready work exactly as for delivery.
- When status is `ready_for_pickup`, show a 4-digit input and a "Verify & Hand over" button:

```
POST /api/v1/food/restaurant/orders/{orderId}/pickup-complete
Authorization: Bearer <restaurant token>
{ "code": "4821" }
```
`200` → `{ data: { order } }`, the order is now `delivered` (move it to Completed).
`400` → show `message` ("Wrong pickup code...", "Mark the order ready before handing it...").

The restaurant never receives the code (`pickupOtp` is empty for pickup orders). If the app
currently shows a pickup code or "share with rider" for these orders, remove that for `pickup` only.
