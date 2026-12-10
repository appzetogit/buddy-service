# Flutter: category deactivate / reactivate (Food + Marketplace)

The server already hides a deactivated category everywhere. No new API. This note is what the apps must respect.

## Rules (server side, already live)
- **Food**: admin deactivates a category -> the category disappears from the category lists, search and the restaurant menu, and **all items in it disappear too** (`/food/restaurant/restaurants/:id/menu`, `/food/restaurant/public/foods`, `/food/search/*`). Reactivate -> everything comes back exactly as before (items are never edited). The public foods list was cached for 2 minutes; the server now clears that cache the moment the admin toggles a category.
- **Marketplace**: admin deactivates a **header** category -> its categories, **sub-categories and all products** under it are switched off (storefront, search, seller catalog). Reactivate the header -> only what that header switched off comes back; a product/category the admin had turned off by hand stays off.
- A restaurant cannot pick a deactivated category when adding an item.

## What the apps must do
1. **Do not cache** category / menu / product lists on the phone for long (a few minutes at most), and refresh them on app resume. Otherwise a deactivated category stays visible until the cache expires.
2. Render only what the API returns. In the Food menu each section has `categoryIsActive` / `categoryDisabled`; if `categoryDisabled` is true, hide the section.
3. If an item in the cart belongs to a category that was deactivated meanwhile, the order calculation/placing can reject it. Show the server message and let the customer remove the item.
4. Restaurant / seller apps: the category pickers only list active categories; after an admin reactivates, a pull-to-refresh shows it again.
