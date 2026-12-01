# Business categories (Fast Fav & More cards) - seller picks, customer filters - Flutter guide

Base URL `https://sooperbuddy.in/api/v1`. Backend, web admin, web seller panel and web customer app are live; this guide is for the **Seller app** and the **Customer (Marketplace) app**.

## 1. The idea
- Admin creates **cards** in *Marketplace admin -> Marketing Tools -> Fast Fav & More* (image + label, section Fast Fav or More). Each card is now also a **business category**.
- A **seller** chooses **any number** of these cards as the business categories of their shop (during onboarding step 1, and later in Profile).
- The **admin** sees them everywhere: seller lists (Active / Waiting for review), seller detail (editable), and on each card "N shops" with the list of those shops.
- The **customer** sees the cards ("Shop by category") and, when opening one, only the shops whose sellers picked it (filtered by the customer's delivery area). Cards nobody picked yet are hidden from customers.
- The card `id` is the same `_id` the existing home-tiles API returns (`GET /quick-commerce/home-tiles`, and `homeTiles` in `GET /quick-commerce/bootstrap`).
- The old free-text `shopInfo.businessType` is untouched; it is only a fallback in admin lists for sellers who picked nothing yet.

## 2. Seller app

Auth: seller Bearer token (same as the rest of `/seller/...`; works during onboarding too).

### 2.1 Load the options and the current selection
`GET /seller/business-categories`
```json
{ "success": true, "message": "Business categories",
  "result": {
    "available": [ { "id": "6a1...", "label": "Grocery", "subtitle": "", "imageUrl": "https://...", "sectionType": "fast_fav", "status": "active", "sortOrder": 0 } ],
    "selected":  [ { "id": "6a1...", "label": "Grocery", "imageUrl": "https://..." } ],
    "selectedIds": ["6a1..."] } }
```
(`result` is also `data` in some responses - the seller APIs wrap in `result`.)

### 2.2 Save (the whole selection, replace)
`PUT /seller/business-categories`
```json
{ "categoryIds": ["6a1...", "6a2..."] }
```
Send `[]` to clear. Success `200` -> `{ result: { selected:[...], selectedIds:[...] } }`.
Errors `400`: `One of the selected business categories is invalid` / `... is not available any more` (the admin deactivated or deleted that card - reload the list), `categoryIds must be a list`. `404 Seller not found`.
Only **active** cards can be chosen. A card the admin deactivates later stays on the seller's list in admin but disappears from customers.

### 2.3 Also in the profile
`GET /seller/profile` now returns `businessCategoryIds: [..]` and `businessCategories: [{id,label,imageUrl,...}]`. Show them in the profile header/card.

### 2.4 Screens
1. **Onboarding step 1 (Business Profile):** below "Business type" show a grid of the `available` cards (image + label, 2-3 per row), multi-select with a check badge and "N selected". It is optional. On "Next": first save the step as today, then `PUT /seller/business-categories` if at least one card is selected.
2. **Profile -> Business categories card:** same grid, preselected from `selectedIds`, "Save categories" button enabled only when the selection changed, "Reset" to undo. Toast "Business categories saved".
3. Empty state when `available` is empty: "No business categories are available yet."

## 3. Customer (Marketplace) app

No auth needed for these two. Always send the delivery location when known: `lat`, `lng`.

### 3.1 Cards for the home screen
`GET /quick-commerce/business-categories?lat=22.7&lng=75.8&hideEmpty=true`
```json
{ "success": true, "serviceAvailable": true,
  "results": [ { "id":"6a1...", "label":"Grocery", "subtitle":"", "imageUrl":"https://...", "sectionType":"fast_fav", "sortOrder":0, "shopCount":4 } ] }
```
- `shopCount` = live shops (approved, active) in the customer's zone that picked the card. With `hideEmpty=true` cards with 0 shops are left out.
- If the area is not serviced: `serviceAvailable:false`, `results:[]` and a `message` - show the usual "service not available" state.
- UI: a "Shop by category" horizontal row on the Marketplace home (image, label, "N shops"). Tapping a card opens the shops list below.

### 3.2 Shops of one card (filter)
`GET /quick-commerce/stores?lat=..&lng=..&businessCategoryId=6a1...`
Same response as the existing stores list (`results[]` with `shopName`, `shopImage`, `rating`, `distanceKm`, `isOpen`, `openingHours`, `deliveryMinutes`, `productCount`, `offers`, `categoryIds`) plus, for each shop:
```json
"businessCategories": [ { "id":"6a1...", "label":"Grocery", "imageUrl":"https://..." } ]
```
Without `businessCategoryId` you get all shops (as before). Shops are sorted nearest first.

### 3.3 Screens
1. **Home:** "Shop by category" row (3.1).
2. **Shops screen** (the existing "Shop by Store"): title = the card label; a **filter chip row** at the top: `All` + every card from 3.1 (with `shopCount`), the opened card preselected. Tapping a chip reloads `GET /stores` with/without `businessCategoryId`. Each shop card can show its `businessCategories` as small tags.
3. Opening a shop works exactly as before (`GET /products?sellerId=...`).
4. Cache: the lists are cached for about a minute on the server; pull-to-refresh is enough.

## 4. Admin (web, no Flutter work)
- *Fast Fav & More*: every card shows "N shops" (button -> list of those shops with approval state).
- *Sellers -> Active / Waiting for Review*: the Category column shows the picked business categories; *Seller detail* has a **Business categories** card where the admin can fix the selection (`PUT /quick-commerce/admin/seller-requests/{sellerId}/business-categories { categoryIds }`).

## 5. QA checklist
1. Admin creates 3 cards. Seller A picks 2, seller B picks 1, seller C none -> admin card counts 1 / 2 / ... correct, admin seller list shows the picked names.
2. Seller saves 0 cards -> allowed; customer sees nothing for that seller under any card.
3. Customer in the shop's zone: card appears with the right `shopCount`; opening it lists only those shops; chip "All" lists every shop.
4. Customer outside the zone: `serviceAvailable:false` / empty list.
5. Admin deactivates a card -> it disappears for customers and from the seller's selectable list; sellers who had picked it keep the id (admin sees it as inactive).
6. Seller picks a card, admin removes the shop's approval -> shop disappears for customers, still visible in admin.
7. Seller app: onboarding step 1 selection is saved after "Next", and appears in Profile.
