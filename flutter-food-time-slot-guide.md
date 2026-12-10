# Food time slot: Flutter guide (Restaurant app + Customer app)

A dish can be limited to a daily window, for example 6:00 AM - 10:00 AM (India time).

## Restaurant app

On the add / edit item screen:

1. Switch "Show only at a particular time" (off = all day).
2. When on, two time pickers, **From** and **To**, in 12-hour AM / PM form.
3. Send with the usual create / update call.

```dart
String hhmm(TimeOfDay t) =>
    '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}'; // 24h for the API

final slot = {
  'availableFrom': slotOn ? hhmm(from) : '',
  'availableTo': slotOn ? hhmm(to) : '',
};

Future<TimeOfDay?> pick(BuildContext context, TimeOfDay initial) => showTimePicker(
      context: context,
      initialTime: initial,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(alwaysUse24HourFormat: false),
        child: child!,
      ),
    );
```

- `POST /api/v1/food/restaurant/foods`, `PATCH /api/v1/food/restaurant/foods/:id`
- Both `''` removes the slot. Leaving the two keys out keeps the saved one.
- Do not allow From == To. From later than To means it runs past midnight.
- Changing only the time does not go to admin approval. Read `approvalStatus` from the response before showing "sent for approval".
- `GET /api/v1/food/restaurant/menu` items have `availableFrom`, `availableTo` (24h) and `timeSlotLabel` ("6:00 AM - 10:00 AM"). Show the label on the item card.

## Customer app

- The menu and search APIs already leave out items outside their time. No filtering in the app.
- Refresh the menu when the screen is reopened or the app returns to the foreground, and do not keep it cached for more than a minute.
- An item in the cart can go out of its time. Calculate / place order then returns HTTP 400 with a message such as
  `"Poha" is available only from 6:00 AM to 10:00 AM`. Show that message and let the customer remove the item.
- For scheduled orders send `scheduledAt` when placing the order; the time slot is checked against it.

## Edit item screen: "Item not found"

`GET /api/v1/food/restaurant/menu` returns only 20 items per page. To load one item for editing, call
`GET /api/v1/food/restaurant/menu?itemId=<foodId>` instead of searching the first page.


---

# UPDATE (supersedes the section above where they differ): days + months, always listed, schedule-only outside the window


## What changed
A dish can now have an **instant-order window**: daily time (`availableFrom`–`availableTo`), weekdays and months.
- The dish is **always listed** to customers (24 h) — it is no longer hidden outside its window.
- Inside the window the customer can order it **instantly**.
- Outside the window the customer can **only schedule** it, for a time that falls inside the window.
- All times are **IST (Asia/Kolkata)**.

## New / changed fields on a food item (menu, admin list, search)
| Field | Type | Meaning |
|---|---|---|
| `availableFrom` / `availableTo` | `"HH:mm"` 24h, or `""` | Daily window. `from > to` runs past midnight. `""` = all day |
| `availableDays` | `int[]` 0=Sun … 6=Sat | `[]` = every day |
| `availableMonths` | `int[]` 1=Jan … 12=Dec | `[]` = every month |
| `timeSlotLabel` | string | e.g. `8:00 AM - 10:00 AM` (menu API) |
| `orderableNow` | bool | Server's view at response time (menu API). Prefer recomputing locally, see below |

Overnight window with days: the part after midnight belongs to the **previous** day's window
(Sunday 22:00–02:00 includes Monday 01:00).

## Restaurant / Admin apps (add or edit food)
Send in create/update body (same endpoints as before):
```json
{ "availableFrom": "08:00", "availableTo": "10:00", "availableDays": [0,6], "availableMonths": [1,2,3] }
```
- Send `""` for both times and `[]` for days/months to clear the restriction.
- Empty array or all 7 days / all 12 months = no restriction.
- Time changes do **not** need re-approval.
- UI: time pickers + 7 day chips + 12 month chips (none selected = every day/month).
- Invalid values (day outside 0–6, month outside 1–12, from == to) return 422.

## Customer app
1. Show every dish. If it has a window, show a note: `Available now · 8:00 AM - 10:00 AM · Sun · Jan, Feb`
   or `Schedule only · …` (amber).
2. Store the 4 fields on the cart line.
3. Cart: if **any** cart item is outside its window **now** → force "Scheduled" mode, no "Order now".
4. Schedule picker: allow only date/time where **every** cart item is inside its window
   (check with the function below). Allow dates up to **7 days** ahead when the cart has windowed items
   (server limit: min 30 min, max 7 days ahead).
5. Place order with `scheduledAt` (ISO with offset). Scheduled orders already activate automatically near that time.

```dart
bool inSlot(Map f, DateTime at) {
  final ist = at.toUtc().add(const Duration(hours: 5, minutes: 30));
  final from = f['availableFrom'] ?? '', to = f['availableTo'] ?? '';
  final days = List<int>.from(f['availableDays'] ?? []);
  final months = List<int>.from(f['availableMonths'] ?? []);
  final clock = '${ist.hour.toString().padLeft(2, '0')}:${ist.minute.toString().padLeft(2, '0')}';
  if (months.isNotEmpty && !months.contains(ist.month)) return false;
  final hasWindow = from != '' && to != '';
  final day = ist.weekday % 7; // Dart: Mon=1..Sun=7 -> Sun=0
  final slotDay = hasWindow && from.compareTo(to) > 0 && clock.compareTo(to) < 0 ? (day + 6) % 7 : day;
  if (days.isNotEmpty && !days.contains(slotDay)) return false;
  if (!hasWindow) return true;
  return from.compareTo(to) < 0
      ? clock.compareTo(from) >= 0 && clock.compareTo(to) < 0
      : clock.compareTo(from) >= 0 || clock.compareTo(to) < 0;
}
```

## Server enforcement (already live)
Order create checks each item at the order time (`scheduledAt` or now). Outside the window the API returns 422:
`"<dish>" can be ordered only 8:00 AM to 10:00 AM | Sun. Schedule it for a time inside that window.`
Show that message and open the schedule picker.
