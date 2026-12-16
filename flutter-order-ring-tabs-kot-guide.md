# Flutter (Restaurant app): order ring, real-time tabs, popups, KOT font

The web panel is already fixed. The app needs the same rules. There are **no new APIs**.

## 1. Ring only for a new order
Start the ring only for:
- FCM `data.type` = `new_order` or `order_resent_to_restaurant` (`dining_booking` for a new table booking)
- socket event `new_order`

Every other push (status update, rider update, OTP, offers) shows a normal notification with **no order ring**.
Check the Android notification channel too: the loud order sound must be on a channel used only by the types above.

Stop the ring, and never start it again for that order, when:
- the restaurant accepts or rejects it in the app, or
- socket `order_status_update` arrives with `orderStatus` (or `myPickupStatus`) containing
  `preparing`, `ready`, `picked_up`, `reached_drop`, `out_for`, `delivered`, `completed`, `cancel` or `reject`
  (it was handled on the web or on another phone).

`confirmed` alone does **not** mean the restaurant accepted it; do not stop the ring on it.

```dart
final handledOrders = <String>{}; // keep for the whole app session
final handled = RegExp(r'preparing|ready|picked_up|reached_drop|out_for|delivered|completed|cancel|reject');

void onNewOrder(String orderKey, String status) {
  if (handledOrders.contains(orderKey) || handled.hasMatch(status)) return;
  ringer.start(orderKey); // one shared player: starting again must not add a second loop
}

void markHandled(String orderKey) {
  handledOrders.add(orderKey);
  ringer.stop(orderKey);
}
```
- Keep **one** ring player for the whole app (not one per screen).
- Match an order by both `_id` and `orderId`; payloads use either.
- After a socket reconnect or app resume, an old `new_order` can arrive again: check
  `GET /food/restaurant/orders/{id}` before ringing for it.
- Stop the loop after 2 minutes.

## 2. Tabs update in real time
- On `order_status_update` and `new_order`, reload the order list.
- Also reload every 15 seconds while the app is in the foreground, and on resume.
- If a reload fails, keep the list on screen; do not clear it.
- Each order sits in **one** tab, decided by its current status:

| Tab | Status |
|---|---|
| Scheduled | scheduled order, status `scheduled` / `created` / `confirmed` |
| Preparing | `preparing` |
| Ready | `ready_for_pickup` |
| Out for delivery | `picked_up` |
| Completed / Cancelled | `delivered` / `cancelled_*` |

("All" shows everything.)

## 3. Order popups
- Accept, reject, cancel and order detail sheets: up to **94% of screen height** (`isScrollControlled: true`).
- Show every item: the list scrolls, buttons stay fixed at the bottom. Item text at least 16 sp.
- **Prep timer** on every `preparing` order (card and detail): count down to `prepDueAt` every second as
  `MM:SS min left` (green), then `Late by MM:SS`. **Red** in the last 5 minutes and after time is over.
- "+5/+10/+15 min" buttons: see `flutter-prep-time-extend-guide.md`.

## 4. KOT print: bigger, darker
The server now wraps lines at **24 (58mm) / 36 (80mm)** characters. Print every line bold and double height.
Code and details: `flutter-kot-print-guide.md`.
