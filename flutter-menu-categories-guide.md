# Flutter: restaurant menu – category chips and a missing last category

## The problem
The public restaurant menu comes in pages of items (the app asks `limit=15`). A restaurant with
many items (e.g. 264 items = 18 pages) shows a category only after the page that holds its first
item is loaded. A category whose items sit on a late page (e.g. "Kaju Sweets", first item on
page 15) did not show up. The web app also built its category chips from the loaded sections only,
so those chips were missing too.

## What the API gives you (unchanged)
`GET /api/v1/food/restaurant/restaurants/{idOrSlug}/menu?page=1&limit=15` (the same call the app already makes) returns:

```
data.menu.sections    -> items of THIS page, grouped by category
data.menu.categories  -> EVERY category of the restaurant, with itemCount (not only this page)
data.menu.pagination  -> page / totalPages / hasNextPage ...
```

`categories[].name` and `itemCount` are always complete. Do **not** build the chips from `sections`.

## New (backend, optional query param – nothing else changed)
`...&category=<category name>` returns only the items of that category (case-insensitive exact
name match). Use `limit=200` with it to get the whole category in one call.

```
GET /api/v1/food/restaurant/restaurants/{idOrSlug}/menu?page=1&limit=200&category=Kaju%20Sweets
```

## What to change in the app
1. **Chips / category list**: build from `menu.categories` (name + `itemCount`), keep the ones with
   `itemCount > 0`. Match a chip to a loaded section by **category name** (case-insensitive,
   trimmed). Do not match by `id`/`categoryId`: in `categories` they are name slugs
   (`kaju-sweets`), in `sections` they are Mongo ids.
2. **Keep the chips** when the next page loads. Pagination should only append items to
   `sections` (merge by section name, skip item ids already present); the chip list stays the one
   from page 1.
3. **Tapping a chip**:
   - section already loaded with `items.length >= itemCount` -> just scroll/filter to it;
   - otherwise call the API with `category=<chip name>&page=1&limit=200`, merge the returned
     section into the list (same name-merge as above), then scroll/filter to it.
4. Optional: show a small loader on the chip while it loads.

## Check
Open "Kundan Mishthan Bhandar Kashipur": all 8 chips must show on first open, and tapping
"Kaju Sweets" must show its 41 items without scrolling through every page.
