# Restaurant prep time, countdown and "late" flag — Flutter guide

## What changed
The time a restaurant enters in onboarding (the old "estimated delivery time", e.g. `15-20 mins`) is now its
**preparation time**. It applies to **all items** of that restaurant.

- When the restaurant **accepts** an order, a prep clock starts: `prepDueAt = accept time + prep minutes`.
- The restaurant panel shows a countdown (`12 min left`) and, once past the due time, **`Late by 4 min`** in red.
- Admin sees the same: a red **Late N min** badge on the order and a new **Orders → Delayed (kitchen late)** page.
- No change to rider, customer ETA or payouts. Orders accepted before this release have no clock until they are marked ready.

## 1. Restaurant app — onboarding / profile
- Rename the field label to **Preparation time** (same API field: `estimatedDeliveryTime`, e.g. `"15-20 mins"`).
- Helper text: *How long your kitchen takes to prepare an order. It applies to all your items, and an order not ready by this time shows as delayed.*
- Validate that the text contains a number (e.g. `15-20 mins`); the **larger** number is used (`15-20` → 20 min).
- Admin Add/Edit Restaurant: same label change.

## 2. Restaurant app — new order and live orders
New fields on every order in the restaurant orders API (`GET /food/restaurant/orders`, socket order payloads):

| Field | Type | Meaning |
|---|---|---|
| `prepMinutes` | number | This restaurant's prep minutes for the order |
| `prepStartedAt` | ISO date / null | When the restaurant accepted (clock start) |
| `prepDueAt` | ISO date / null | `prepStartedAt + prepMinutes` |
| `prepReadyAt` | ISO date / null | When the kitchen marked the order ready |
| `prepDelayMinutes` | number | Minutes late right now (0 = on time) |

- **New-order accept card:** show `prepMinutes` as the prep time (it is no longer editable; the old stepper default of 11 is replaced).
  Accept as before (`PATCH` order status `preparing` / `confirmed`); do **not** send a prep time.
- **Preparing list:** replace the ETA with a live countdown from `prepDueAt`:
  - `prepDueAt > now` → `"{ceil(minutes left)} min left"` (normal colour)
  - otherwise → `"Late by {ceil(minutes past)} min"` (red)
  - tick every second locally; no extra API calls.
- Mark ready as before (`ready_for_pickup`); the clock stops (`prepReadyAt` set).

```dart
String? prepLabel(DateTime? due, DateTime now) {
  if (due == null) return null;
  final diff = due.difference(now);
  if (diff.inSeconds > 0) return '${(diff.inSeconds / 60).ceil()} min left';
  return 'Late by ${((-diff.inSeconds) / 60).ceil().clamp(1, 9999)} min';
}
```

## 3. Admin app (if it has Orders)
- `GET /food/admin/orders?delayed=true` → only orders accepted, not ready and past `prepDueAt`.
- Each order has `prepDueAt`, `prepReadyAt`, `prepDelayMinutes`; show a red `Late N min` chip when `prepDelayMinutes > 0`
  (`Was late N min` once `prepReadyAt` is set).

## Notes
- Item-level `preparationTime` is only a fallback now (used when a restaurant has no prep time saved).
- The restaurant web panel still auto-marks an order ready when its **delivery ETA** (not the prep time) runs out; the Flutter app can keep its own rule.
