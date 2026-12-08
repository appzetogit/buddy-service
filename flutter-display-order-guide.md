# Display Order: what the Flutter apps must do

The admin now chooses which restaurants, categories, food items, sellers and products the customer sees first.
The server already returns the lists in that order. **No new API and no new field to send.**

## Customer app

1. **Show lists in the order the API returns them.** Remove any default client-side sorting (by name, date, distance) on these:

| Screen | API |
|---|---|
| Food restaurant list | `GET /api/v1/food/restaurant/restaurants` |
| Food categories | `GET /api/v1/food/restaurant/categories/public` |
| Restaurant menu (sections and items) | `GET /api/v1/food/restaurant/restaurants/:id/menu` |
| Marketplace categories / subcategories | `GET /api/v1/quick-commerce/categories` |
| Marketplace stores | `GET /api/v1/quick-commerce/stores` |
| Marketplace products and home | `GET /api/v1/quick-commerce/products`, `/home`, `/bootstrap` |

2. **Restaurant list: do not send `sortBy` by default.** Admin positions apply only when `sortBy` is absent. Send it only after the customer picks a sort in the filter sheet, and drop it when they clear the filter.

```dart
final params = <String, dynamic>{
  'lat': lat,
  'lng': lng,
  if (selectedSort != null) 'sortBy': selectedSort,
};
```

3. Menu: keep `sections` and `items` as received. If you already sort sections by `sortOrder`, that is fine: it now holds the final order.

4. If you group categories by `parentId` (header, category, subcategory), keep the received order inside each group.

5. Do not cache these lists for a long time; refresh on pull-to-refresh and on app start.

## Restaurant / Seller / Driver apps

No change.
