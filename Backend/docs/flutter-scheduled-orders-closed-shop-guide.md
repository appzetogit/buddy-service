# Flutter guide: scheduled orders when the restaurant / shop is closed (Food + Quick Commerce)

Base URL: `https://sooperbuddy.in/api/v1`.

## Rule (same for Food and QC)
| Customer action | Restaurant / shop closed now | Result |
|---|---|---|
| **Instant** order | closed | **Blocked** (as before) |
| **Scheduled** order | closed now, but **open at the chosen time** | **Allowed** |
| **Scheduled** order | closed at the chosen time (or closed that whole day) | **Blocked** - customer must pick another time |

A scheduled order is created with the open hours of the **scheduled time**, never "now". The order is parked as `scheduled` and goes live ~30 minutes before the slot. Nothing changes for normal (instant) orders.

---

## FOOD

### Cart / menu
- Closed restaurant: the menu is still browsable and **items can be added when the customer is in "Schedule" mode**. Do NOT show "Restaurant is offline" for add-to-cart in schedule mode.
- Offer **Schedule it** (default to schedule mode when the restaurant is closed now).
- Cart screen: if the cart contains a closed restaurant and the customer is **not** scheduling, keep the "Place order" button disabled and show "Schedule for later / Remove items". If scheduling is on, enable it.

### Slots (build them in the app from the restaurant's `outletTimings`)
- Day of the **selected date** -> `outletTimings.timings[day]` (`isOpen`, `openingTime`, `closingTime`).
- Day closed / no timings -> show "Closed on this day", no slots.
- Slots = every full hour from `ceil(openingTime)` to `floor(closingTime)` (overnight: closing < opening means next day).
- Today: only slots **at least 30 minutes from now** (server rule `MIN_SCHEDULE_LEAD_MINUTES = 30`). Max **7 days** ahead (`MAX_SCHEDULE_LEAD_DAYS = 7`).
- The restaurant manual "accepting orders" switch being OFF does **not** block a scheduled order any more; only the opening hours at the slot do.

### Calls
1. Bill quote: `POST /food/orders/calculate` - when scheduling add `"allowScheduling": true` (otherwise a switched-off restaurant is rejected at quote time).
2. Place order: `POST /food/orders` with `scheduledAt` (ISO-8601 **with offset**, e.g. `2026-12-03T19:00:00+05:30`). Same body as an instant order.
3. Razorpay flow: the same `scheduledAt` goes in the create-payment body; the verified order is created as scheduled.

### Errors (HTTP 400, `message`)
- `Scheduled time must be at least 30 minutes from now`
- `Scheduled time cannot be more than 7 days from now`
- `Restaurant <name> will be closed at your scheduled time. Please pick a different time within operating hours.` -> keep the cart, reopen the slot picker.
- `Restaurant <name> is closed right now...` -> only for instant orders (no `scheduledAt`).

---

## QUICK COMMERCE (shops)

### Opening hours
Each seller has one string `openingHours` (e.g. `09:00 - 21:00` or `9:00 AM - 9:00 PM`, IST). Missing/invalid hours = always open. Overnight (`22:00 - 06:00`) is supported.

### Add to cart
- Closed shop: **allow adding to the cart now** (server `POST /quick-commerce/cart/add` no longer returns `SHOP_CLOSED`). Show a small tag "Shop closed - schedule your order" instead of hiding / disabling the Add button.

### Checkout
- If any shop in the cart is closed **now**:
  - If admin schedule setting is on (`GET /quick-commerce/delivery-options` -> `schedule.enabled`): switch the checkout to **Scheduled** automatically and hide "Cancel schedule".
  - If schedule is disabled: show "Shop closed and scheduled orders are not available" and block the order.
- Slot rules (from `delivery-options.schedule`): `minAheadMinutes`, `maxDays`.
- Validate on the app: the chosen time (converted to IST) must lie inside **every** shop's `openingHours`; otherwise show `Shop is closed at that time. Open hours: ...`.
- Place order: `POST /quick-commerce/orders` with `scheduledAt` (ISO UTC/offset). Instant orders to a closed shop still return `SHOP_CLOSED`.

### Error codes
| Code | Meaning | App action |
|---|---|---|
| `SHOP_CLOSED` (instant) | `Shop is currently closed. Open hours: ...` | Offer "Schedule it" |
| `SHOP_CLOSED` (with `scheduledAt`) | `Shop is closed at your scheduled time...` | Re-open the time picker |
| 400 `Scheduled orders are not available right now` | admin turned scheduling off | Show message |
| 400 `Please pick a time at least N minutes from now` | lead time | Re-open picker |

---

## QA checklist
- [ ] Food, restaurant closed now (outside hours): add items in schedule mode, pick tomorrow 1 PM -> order placed as `scheduled`.
- [ ] Food, restaurant switched OFF manually: scheduled order for a time inside hours works; instant order still blocked.
- [ ] Food, slot after closing time -> error "will be closed at your scheduled time".
- [ ] Food, day marked closed -> no slots shown.
- [ ] Food, restaurant open now: instant + scheduled both work as before.
- [ ] QC, shop closed now: Add works, checkout auto-switches to Scheduled, slot outside hours rejected, slot inside hours placed (`orderStatus: scheduled`).
- [ ] QC, shop open now: nothing changes.
- [ ] QC, admin schedule disabled + closed shop: clear message, no order.
- [ ] Scheduled order appears in the seller/restaurant app as a scheduled order and activates ~30 min before the slot.
