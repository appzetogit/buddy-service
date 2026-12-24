# Bulk Excel upload (Food items / Marketplace products) — Flutter guide

Ek hi common Excel template ab sab restaurants / sellers ke liye chalta hai. Pehle se chal rahe API aur purane per-restaurant / per-seller template **waise hi chalte hain**; app me kuch naya zaroori nahi hai. Niche wahi hai jo app me add kar sakte ho.

## Kaun kya karta hai

| Kaun | Template me ID column | Server kya karta hai |
|---|---|---|
| Admin (restaurant/seller select kiye bina) | `Restaurant ID` (Food) / `Seller ID` (QC) pehla column | Har row us ID ke restaurant/seller me add / update / delete hoti hai. Ek file me kai restaurants/sellers ho sakte hain |
| Admin (restaurant/seller select karke) | Column ignore | Sab rows select kiye gaye restaurant/seller me jaati hain (purana flow) |
| Restaurant / Seller (apna panel / app) | Column ignore | Hamesha login wale ki apni ID lagti hai. File me kisi aur ki ID likhi ho to bhi doosre ke yaha kuch nahi jaata |

## Endpoints (naye nahi, wahi purane)

Restaurant app (token = restaurant):
- `GET  /food/restaurant/foods/bulk-template` – blank template
- `GET  /food/restaurant/foods/bulk-export` – maujooda items (update/delete ke liye, `Item ID` ke saath)
- `POST /food/restaurant/foods/bulk-upload` – multipart: `file` (xlsx), `dryRun=true` (sirf check), `async=true`
- `GET  /food/restaurant/foods/bulk-upload/:jobId` – progress

Seller app (token = seller):
- `GET  /quick-commerce/seller/products/bulk-template`
- `GET  /quick-commerce/seller/products/bulk-export`
- `POST /quick-commerce/seller/products/bulk-upload`
- `GET  /quick-commerce/seller/products/bulk-upload/:jobId`

Admin (sirf web panel use karta hai; app me chahiye to):
- `GET /food/admin/foods/bulk-template` (restaurantId optional — na do to common template), `bulk-export?restaurantId=` (zaroori)
- `GET /quick-commerce/admin/products/bulk-template` (`sellerId` optional), `bulk-export?sellerId=` (zaroori)
- Upload me `restaurantId` / `sellerId` form field ab optional hai.

## Template columns

Food: `[Restaurant ID]` Food Name, Description, Price, Food Type, Category, Variants, Image URL, (export me) `Action`, `Item ID`
QC: `[Seller ID]` Product Name, Description, Brand, Category Path, Tags, Price, Sale Price, Stock, Variant Label, Image URLs, Variants, Variant Image URLs, (export me) `Action`, `Product ID`

- Common template me ek `Restaurants` / `Sellers` sheet hoti hai (ID + naam) — wahin se ID copy karni hai.
- Common file me Food ki `Category` text me likhni hai (dropdown sirf per-restaurant file me). Naya naam likhne par nayi category banti hai (admin upload me turant live, restaurant upload me admin approval).
- QC ka `Category Path` dropdown common file me bhi hai (categories global hain).

## Update aur Delete

- **Update:** export download karo → cell badlo → wapas upload. `Item ID` / `Product ID` se row apna item dhundti hai. Khali cell = purani value rakho.
- **Delete (naya):** export me `Action` column me `Delete` chuno. `Item ID` / `Product ID` zaroori hai; sirf naam se delete kabhi nahi hota. Galat ID ya bina ID ki row error aati hai, baki rows chalti hain.
- Pehle `dryRun=true` se check karo: delete wali rows `action: "delete"` dikhti hain aur kuch delete nahi hota. Fir wahi file bina `dryRun` ke upload karo.

## Response (dryRun aur real, dono)

```json
{
  "dryRun": false,
  "created": [{ "row": 2, "id": "...", "name": "..." }],
  "updated": [{ "row": 3, "id": "...", "name": "..." }],
  "deleted": [{ "row": 4, "id": "...", "name": "..." }],
  "failed":  [{ "row": 5, "name": "...", "reason": "Restaurant ID \"...\" not found" }],
  "rows": [{ "row": 2, "name": "...", "restaurant": "Shree", "action": "create|update|delete|error", "errors": [] }],
  "newCategories": [],
  "totalRows": 5
}
```

- `deleted` naya key hai; purane app jo isse nahi padhte unpar asar nahi.
- `rows[].restaurant` (Food) / `rows[].seller` (QC) sirf admin common file me aata hai.
- `async=true` bhejoge to turant `{ jobId, total }` (HTTP 202) milta hai; `GET .../bulk-upload/:jobId` se `state` (`running|done|failed`), `processed`, `total`, aur `done` par `result` (upar wala object) milta hai.

## App me kya dikhana (agar app me bulk upload hai)
1. File check ke baad table me `action == delete` wali rows alag rang (orange) me, "Will DELETE" label ke saath.
2. Result me created / updated / **deleted** / failed ki ginti.
3. Delete wali rows ke liye confirm dialog.
