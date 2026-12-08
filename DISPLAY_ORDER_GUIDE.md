# Display Order: admin chooses what customers see first

## Where

| Panel | Menu | What can be positioned |
|---|---|---|
| Food admin | Display Order (`/admin/food/display-order`) | Restaurants, Categories, Food Items (pick the restaurant first) |
| Marketplace admin | Display Order (`/admin/quick-commerce/display-order`) | Sellers, Header / Category / Subcategory, Products (pick the seller first) |

## How to use

1. Open the tab (and pick the restaurant / seller / header if asked).
2. Press **Add** on the items that should come first.
3. Type a position number, or use the arrows.
4. Press **Save positions**.

## Rules

- Positioned items come first, in that order. All others follow in the same order as before.
- Removing an item from the list removes its position.
- Restaurants: the position applies to the default list. If the customer chooses a sort (rating, price, newest, distance), the customer's choice is used.
- A position does not make anything visible: a restaurant outside the customer's area or an unapproved item stays hidden.
- Food category positions order both the home categories and the sections inside a restaurant menu.
- Restaurant positions are one list for all zones; inside a zone the same relative order is kept.
- Search results are not affected.

## API

`GET /api/v1/food/admin/display-order?type=restaurant|category|food&parentId=<restaurantId for food>`
`GET /api/v1/quick-commerce/admin/display-order?type=seller|category|product&parentId=<header or category id, or sellerId>`

Response: `data.items = [{ id, name, image, note, position }]` (`position` is `null` when not set).

`PUT` on the same URL: `{ "type": "restaurant", "parentId": "...", "ids": ["first", "second"] }`.
`ids` replaces all positions of that list; `[]` clears them.

Stored as `displayRank` on the record (bigger comes first).
