# Food time slot: show a dish only at certain hours

Example: Poha only from 6:00 AM to 10:00 AM.

## How to set it

- **Restaurant panel**: add or edit an item, tick **Show only at a particular time**, choose From and To (AM / PM), save.
- **Admin panel**: Foods list, add or edit a food, same box.
- Untick the box and save to show the item all day again.

## Rules

- Times are India time (IST) and repeat every day.
- Outside the slot the item is hidden from the customer menu and search, and it cannot be ordered.
- A scheduled order is checked against its delivery time.
- A slot like 10:00 PM to 2:00 AM runs past midnight.
- Changing only the time slot does **not** need admin approval. Changing name, price, photo, category etc. still does.
- The restaurant and admin always see the item in their own lists.
- A change reaches the customer within about a minute.

Add-ons and Marketplace products do not have time slots. Bulk Excel has no time columns.

## API

Add / edit food (restaurant `POST /food/restaurant/foods`, `PATCH /food/restaurant/foods/:id`; admin `POST` / `PATCH /food/admin/foods`):

```json
{ "availableFrom": "06:00", "availableTo": "10:00" }
```

`"6:00 AM"` is also accepted. Send both. Both `""` = all day. Not sent = unchanged.
