# Bulk Excel upload + Restaurant / Seller public ID — FINAL Flutter guide

Is guide me do cheezein hain: (1) restaurant aur seller ki **public ID** (`REST######` / `SELL######`), (2) **ek common Excel template** jisse add / update / delete teeno hote hain.

**Flutter ke liye zaroori kaam kam hai.** Purane sab API aur purane Excel template **waise hi chalte hain**; kuch toot nahi raha. Niche "App me kya karna hai" me wo list hai jo app me dikhana / jodna chahiye.

---

## 1. Public ID

Har restaurant aur har seller ko ek **saved, unique ID** milti hai:

| Kiski | Format | Example |
|---|---|---|
| Restaurant | `REST` + 6 digit | `REST754830` |
| Seller | `SELL` + 6 digit | `SELL167417` |

- Naya restaurant / seller onboard hote hi ID apne aap ban jaati hai (khud onboard ho ya admin banaye). Purane sab records ko ID de di gayi hai.
- Field ka naam **`publicCode`**. Ye sirf dikhane aur bulk Excel ke liye hai; baaki saare API abhi bhi lambi Mongo `_id` se chalte hain, unhe mat badlo.
- Kahan milti hai:
  - Seller app: `GET /seller/profile` → `result.publicCode`
  - Restaurant app: restaurant profile (current restaurant) response → `publicCode`
  - Admin lists (restaurants / sellers): har item par `publicCode`
- Excel me ID likhte waqt `REST754830`, `#REST754830`, `rest754830` — teeno chalte hain. Lambi `_id` bhi chalti hai.

---

## 2. Common Excel template — kaun kya karta hai

| Kaun | Template me ID column | Server kya karta hai |
|---|---|---|
| Admin, restaurant/seller **select kiye bina** | `Restaurant ID` (Food) / `Seller ID` (QC), pehla column | Har row us ID ke restaurant/seller me add / update / delete hoti hai. Ek file me kai restaurants/sellers ho sakte hain |
| Admin, restaurant/seller **select karke** | Column ignore | Sab rows select kiye gaye restaurant/seller me jaati hain (purana flow) |
| Restaurant / Seller (apna panel / app) | Column ignore | Hamesha login wale ki apni ID lagti hai. File me kisi aur ki ID ho to bhi doosre ke yaha kuch nahi jaata |

Admin template me ek `Restaurants` / `Sellers` sheet hoti hai (ID + naam), wahan se ID copy karni hai. Jin sellers ne sirf login kiya hai par onboarding poori nahi ki, unka naam nahi hota; unki row me phone ke saath "(onboarding not finished)" likha aata hai.

---

## 3. Endpoints (naye nahi, wahi purane)

**Restaurant app** (restaurant token):
- `GET  /food/restaurant/foods/bulk-template` — blank template
- `GET  /food/restaurant/foods/bulk-export` — maujooda items (update/delete ke liye, `Item ID` ke saath)
- `POST /food/restaurant/foods/bulk-upload` — multipart: `file` (xlsx), `dryRun=true` (sirf check), `async=true`
- `GET  /food/restaurant/foods/bulk-upload/:jobId` — progress
- Addons: `/food/restaurant/addons/bulk-template`, `/food/restaurant/addons/bulk-upload`, `/food/restaurant/addons/bulk-upload/:jobId`

**Seller app** (seller token):
- `GET  /seller/products/bulk-template`
- `GET  /seller/products/bulk-export`
- `POST /seller/products/bulk-upload` (same fields: `file`, `dryRun`, `async`)
- `GET  /seller/products/bulk-upload/:jobId`

**Admin** (web panel; app me chahiye to):
- Food: `GET /food/admin/foods/bulk-template` (`restaurantId` optional — na do to common template), `GET /food/admin/foods/bulk-export?restaurantId=` (zaroori), `POST /food/admin/foods/bulk-upload` (`restaurantId` optional)
- QC: `GET /quick-commerce/admin/products/bulk-template` (`sellerId` optional), `GET .../bulk-export?sellerId=` (zaroori), `POST .../bulk-upload` (`sellerId` optional)

---

## 4. Template columns

**Food:** `[Restaurant ID]` Food Name, Description, Price, Food Type, Category, Variants, Image URL, *(export me)* `Action`, `Item ID`
**Addon:** `[Restaurant ID]` Addon Name, Description, Price, Food Type, Image URL
**QC:** `[Seller ID]` Product Name, Description, Brand, Category Path, Tags, Price, Sale Price, Stock, Variant Label, Image URLs, Variants, Variant Image URLs, *(export me)* `Action`, `Product ID`

(`[...]` wala column sirf admin ke common template me hota hai.)

- **Example rows:** download kiye blank template ki pehli sheet me header ke neeche grey, italic rows hoti hain jinka naam `EXAMPLE - ` se shuru hota hai (sahi ID ke saath bhari hui). Ye sirf samjhane ke liye hain; upload par server unhe **apne aap skip** kar deta hai, rakho ya delete karo.
- Food `Category`: common file me **text** me likhna hai (naya naam likhne par nayi category banti hai: admin upload me turant live, restaurant upload me admin approval). Restaurant ke apne template me Category dropdown hota hai.
- QC `Category Path` dropdown common file me bhi hai ("Header > Category > Subcategory").
- Food `Variants`: `Name:Price:Unit;Name:Price:Unit` (jaise `Small:149:piece;Large:299:piece`), tab `Price` khali.
- QC `Variants`: `Name:Price:SalePrice:Stock;...` (max 5), `Variant Image URLs` `|` se alag.
- Image URL: seedha `http/https` link (jpg, jpeg, png, webp, gif, 8MB tak). Server apni copy save karta hai.
- Ek file me max 500 rows.

---

## 5. Update aur Delete

- **Update:** export download karo → cell badlo → wapas upload. Row `Item ID` / `Product ID` se apna item dhundti hai. **Khali cell = purani value rakho.** Bina ID wali row naam match se update, warna naya item.
- **Delete:** export me `Action` column me `Delete` chuno. `Item ID` / `Product ID` **zaroori** hai; sirf naam se delete kabhi nahi hota. Galat ya khali ID par us row ka error aata hai, baaki rows chalti hain.
- Delete se pehle `dryRun=true` se check karo: delete wali rows `action: "delete"` dikhti hain aur kuch delete nahi hota. Fir wahi file bina `dryRun` ke upload karo.

---

## 6. Response (dryRun aur real, dono)

```json
{
  "dryRun": false,
  "created": [{ "row": 2, "id": "...", "name": "..." }],
  "updated": [{ "row": 3, "id": "...", "name": "..." }],
  "deleted": [{ "row": 4, "id": "...", "name": "..." }],
  "failed":  [{ "row": 5, "name": "...", "reason": "Restaurant ID \"REST000001\" not found" }],
  "rows": [{ "row": 2, "name": "...", "restaurant": "Shree", "category": "...", "action": "create|update|delete|error", "errors": [] }],
  "newCategories": [],
  "totalRows": 5
}
```

- `deleted` naya key hai; purane app jo isse nahi padhte unpar asar nahi.
- `rows[].restaurant` (Food) / `rows[].seller` (QC) sirf admin common file me aata hai.
- `async=true` bhejoge to turant HTTP 202 `{ jobId, total }` milta hai. Fir `GET .../bulk-upload/:jobId` poll karo: `state` (`running` / `done` / `failed`), `processed`, `total`, aur `done` par `result` (upar wala object).

Common errors (row ke `errors` / `failed[].reason`): `Restaurant ID "..." not found`, `Restaurant ID is required` (admin common file me ID khali), `Seller ID "..." not found`, `Item ID is required to delete an item`, `Product ID "..." not found for this seller`, `Category "..." looks like a spelling mistake. Did you mean "..."?`.

---

## 7. App me kya karna hai (sab optional, kuch toot nahi raha)

1. **Profile screen par ID dikhao:** restaurant / seller app me "Your ID: REST754830" (`publicCode`), taaki wo admin ko ID bata sake.
2. **Agar app me bulk upload hai:**
   - file check (`dryRun=true`) ke baad table me `action == "delete"` wali rows orange rang me, "Will DELETE" label ke saath.
   - result me created / updated / **deleted** / failed ki ginti.
   - delete wali rows ke liye confirm dialog.
3. Template download ke baad user ko batao: grey `EXAMPLE - ` rows ko dekh kar bharo, wo upload nahi hoti.
4. Restaurant / seller khud upload kare to Restaurant ID / Seller ID column bharne ki zaroorat nahi.

## 8. Dusri guides (alag kaam ke liye, is guide se juda nahi)
`flutter-delivery-pricing-eta-guide.md` (delivery speed price + ETA) aur `flutter-taxi-vehicle-zone-guide.md` (taxi vehicle zone). Inme koi badlav nahi hua.
