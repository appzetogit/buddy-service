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
