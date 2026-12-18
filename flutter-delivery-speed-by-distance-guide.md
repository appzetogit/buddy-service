# Flutter guide: delivery speed applied automatically by distance (Food + Marketplace)

User app only. Taxi and the driver app have no change.

## What changed

The admin can switch on **Auto apply by distance** (separately for Food and for Marketplace) and give each delivery speed option a "distance up to" limit. When it is on:

- the server picks the option from the delivery distance and adds its charge;
- the customer cannot choose;
- any `deliverySpeedOptionId` / `deliveryOption` the app sends is ignored.

When it is off (the default), nothing changes: the customer chooses as before.

Example limits:

| Option | `maxDistanceKm` | Applies to |
|---|---|---|
| Eco | 2 | 0 to 2 km |
| Standard | 5 | above 2, up to 5 km |
| Super fast | 0 (no limit) | above 5 km |

If no option has `0`, the option with the largest limit also covers longer distances. The app does **not** need to calculate this.

## Food

### 1. Options

`GET /api/v1/food/restaurant/delivery-speed-options`

```json
{ "success": true, "data": {
  "autoByDistance": true,
  "defaultOptionId": "eco",
  "options": [ { "id": "eco", "name": "Eco", "maxDistanceKm": 2, "feeModifier": -5, "time": "45-55 mins" } ]
}}
```

This response is cached for up to 5 minutes, so use the flag from the price response (below) as the final answer.

### 2. Price

`POST /api/v1/food/orders/calculate` (same request as before)

Read from `data.pricing.deliveryFeeBreakdown`:

| Field | Meaning |
|---|---|
| `speedAutoByDistance` | `true`: hide the selector |
| `speedOptionId` | the option that was applied |
| `speedOptionName` | its name |
| `speedFeeModifier` | its charge, already included in `pricing.deliveryFee` |
| `distanceKm` | the distance used |

Do not add `feeModifier` to the total yourself.

### 3. Place order

No change. You may send the applied `speedOptionId` as `deliverySpeedOptionId`, or leave it out.

## Marketplace (Quick Commerce)

### 1. Options

`GET /api/v1/quick-commerce/delivery-options` now also returns `autoByDistance`, and each item in `speedOptions` has `maxDistanceKm`.

### 2. Price

`POST /api/v1/quick-commerce/checkout/preview` (same request; always send `latitude` and `longitude` of the delivery address)

The result now has `speedOption`: the full option object that was applied (or `null` if there are no options). Its charge is already included in `deliveryFee`.

### 3. Place order

`POST /api/v1/quick-commerce/orders`: no change.

## Screen behaviour

When auto is on:

- Show only the applied option, read-only (no radio button, no tap to change).
- Add the line "Applied automatically for your delivery distance".
- Before the price response arrives, show "Delivery speed is set from your delivery distance".
- When the address or cart changes, call the price API again; the applied option can change.
- If delivery is free for the order, the speed charge is not added. Show the option and its time as "FREE".
- Keep your current behaviour for scheduled orders (no speed selector).

## Test checklist

1. Auto off: selector works as before.
2. Auto on, near address: the first slab is applied.
3. Change to a far address: a later slab is applied and the delivery fee changes.
4. Place the order: the order shows the same speed name and fee as the checkout screen.

## Old app versions

An old app still shows the selector, but the server charges by distance. The customer sees the correct total, because it comes from the price API, but the highlighted option may not be the applied one. Update the app before switching auto on.
