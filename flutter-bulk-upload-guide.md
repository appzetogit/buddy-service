# Bulk Upload (Food + Quick Commerce): Flutter guide

For the **Restaurant app** and **Seller app**. What changed:

1. No image folder any more. Picture **links (URLs)** are written inside the Excel.
2. The template has dropdowns (Category, Food Type) made for that restaurant / store. Always download a fresh one.
3. The file can be **checked before importing** (`dryRun=true`).
4. An item with the same name is **updated**, not duplicated.
5. The check returns **every row** (`rows`), so show it as an overview table before import.
6. A category that is not in the dropdown can be **typed**. It is created on import and sent to **admin for approval**.
7. Spelling mistakes in categories are reported as row errors ("Did you mean ...?").
8. Pure veg restaurant: the template already fills Food Type with Veg.

Base URL: `https://sooperbuddy.in/api/v1`. All calls need `Authorization: Bearer <token>`.

## Endpoints

| App | Download template (GET) | Check / import (POST, multipart) |
|---|---|---|
| Restaurant | `/food/restaurant/foods/bulk-template` | `/food/restaurant/foods/bulk-upload` |
| Seller | `/seller/products/bulk-template` | `/seller/products/bulk-upload` |

Template response is an `.xlsx` file (bytes). Save it and open / share it.

### POST fields

| Field | Required | Notes |
|---|---|---|
| `file` | yes | the filled `.xlsx`, max 5 MB, max 500 rows |
| `dryRun` | no | `"true"` = only check, nothing is saved |
| `images` | **remove it** | no longer needed |

## Screen flow

1. "Download Excel Template" button.
2. "Choose Excel file" (`file_picker`, extension `xlsx`).
3. Right after picking, POST with `dryRun=true` and show the result.
4. "Upload & Import" button: POST the same file **without** `dryRun`. Rows with errors are skipped.
5. Show created / updated / failed.

The server downloads every image, so set the request timeout to **10 minutes** for both POSTs and show a loader.

```dart
Future<Map<String, dynamic>> bulkUpload(Dio dio, String path, String filePath, {bool dryRun = false}) async {
  final form = FormData.fromMap({
    'file': await MultipartFile.fromFile(filePath),
    if (dryRun) 'dryRun': 'true',
  });
  final res = await dio.post(
    path,
    data: form,
    options: Options(sendTimeout: const Duration(minutes: 10), receiveTimeout: const Duration(minutes: 10)),
  );
  return Map<String, dynamic>.from(res.data['data']);
}

Future<void> downloadTemplate(Dio dio, String path, String savePath) =>
    dio.download(path, savePath);
```

## Responses

Check (`dryRun=true`):

```json
{
  "success": true,
  "data": {
    "dryRun": true,
    "totalRows": 3,
    "rows": [
      { "row": 2, "name": "Momo", "category": "Tibetan", "newCategory": true, "foodType": "Veg",
        "price": "90", "image": "https://...", "action": "create", "errors": [] },
      { "row": 3, "name": "Rice", "category": "Chiness", "newCategory": false, "foodType": "Veg",
        "price": "100", "image": "", "action": "error",
        "errors": ["Category \"Chiness\" looks like a spelling mistake. Did you mean \"Chinese\"?"] }
    ],
    "newCategories": ["Tibetan"],
    "ok": [ { "row": 2, "name": "Momo", "action": "create" } ],
    "failed": [ { "row": 3, "name": "Rice", "reason": "..." } ],
    "created": [],
    "updated": []
  }
}
```

- `rows`: one entry per Excel row. `action` is `create`, `update` or `error`.
- Seller rows have `stock` instead of `foodType`, and `category` is the full path.
- `price` is text: a number, or the Variants cell.
- `newCategory: true` = the category is new or still waiting for approval.

Import: same shape, with `created` and `updated` filled (`{ row, id, name }`) and `ok` empty.

## Overview screen

- Top line: `X new, Y will update, Z errors`.
- If `newCategories` is not empty, show a yellow note: "New categories: ... Check the spelling. They will be sent to admin for approval."
- One card / table row per item: row number, thumbnail, name, category (+ "new" chip), food type or stock, price, status chip. Show each string of `errors` in red under it.
- A "Show errors only" switch.
- "Upload & Import" imports the good rows; error rows are skipped.

## New category rules

- Restaurant: `Category` cell. Seller: `Header > Category > Subcategory`; **Category and Subcategory** may be new, the **Header must already exist**.
- Until admin approves, the items are saved but **hidden from customers**. A seller's product shows as `approvalStatus: "pending"`; show it as "Waiting for approval".
- A category rejected by admin gives a row error.

**Template belongs to one account.** A template downloaded by another restaurant / store is rejected with HTTP 400:
`This template was downloaded for "<name>". ...`. Show `message` as it is. Always upload the file made from the app's own "Download template".

A wrong file (no file, no rows, over 500 rows) returns HTTP 400 with `message`.

## Excel columns (for in-app help text)

**Food:** Food Name, Description, Price, Food Type (dropdown), Category (dropdown), Variants, Image URL

- Variants: `Small:149:piece;Large:299:piece` (leave blank to use Price)
- Image URL: one direct link (jpg, jpeg, png, webp, gif), up to 8 MB. Optional for food.
- A new category name is added and sent to admin for approval (see "New category rules").
- Restaurant uploads and updates go to **admin approval**, same as single add / edit.

**Seller:** Product Name, Description, Brand, Category Path (dropdown), Tags, Price, Sale Price, Stock, Variant Label, Image URLs, Variants, Variant Image URLs

- Image URLs: up to 3, separated by commas. At least one is required for a new product.
- Variants: `Name:Price:SalePrice:Stock;...`; Variant Image URLs: one group per variant separated by `|`.

**When updating an existing item:** a blank cell keeps the current value.
