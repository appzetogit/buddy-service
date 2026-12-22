# Restaurant app: hide / show a category for this restaurant

A restaurant can now switch a category off **for itself**. Its items in that category leave the customer menu,
search and ordering. The category stays in the restaurant's own menu/inventory with a "Hidden" mark and can be
shown again at any time. Other restaurants using the same (global) category are not affected.
This is separate from the admin switch (admin off = hidden for every restaurant; the restaurant cannot turn it on).

## New API (restaurant token)

`PATCH /api/v1/food/restaurant/categories/:id/visibility`

Body: `{ "hidden": true }` to hide, `{ "hidden": false }` to show again.

Response `data`: `{ "categoryId": "...", "hiddenByRestaurant": true }`
Errors: `404` category not found, `400` invalid id.

## Changed responses (restaurant app)

- `GET /food/restaurant/categories` — every category now has `hiddenByRestaurant: true|false`.
- `GET /food/restaurant/menu` — each section and item has `categoryHiddenByRestaurant` (and `categoryDisabled: true`,
  `categoryIsActive: false` while hidden). `categoryDisabledByAdmin` is still `true` only for the admin switch.

## What to build

1. In the menu / inventory category row add a "Hide from customers" / "Show to customers" action calling the PATCH above.
   Hide the action when `categoryDisabledByAdmin == true`.
2. Show a "Hidden from customers" badge on the category and its items when `categoryHiddenByRestaurant == true`.
3. After the call, update the local category (or refetch the menu).

## Customer app

No new field. Items of a hidden category simply no longer come back from the restaurant menu and search.
Ordering an item of a hidden category (for example from an old cart) now returns the existing error
`"<item>" is currently unavailable`; the app should refresh the cart as it already does for that message.
This also applies when the admin has switched the category off.
