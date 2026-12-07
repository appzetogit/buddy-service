# Bulk Upload (Food + Quick Commerce): Flutter guide

For the **Restaurant app** and **Seller app**. What changed:

1. No image folder any more. Picture **links (URLs)** are written inside the Excel.
2. The template has dropdowns (Category, Food Type) made for that restaurant / store. Always download a fresh one.
3. The file can be **checked before importing** (`dryRun=true`).
4. An item with the same name is **updated**, not duplicated.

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
    "ok": [ { "row": 2, "name": "Margherita", "action": "create" } ],
    "failed": [ { "row": 3, "name": "Bad One", "reason": "Category \"Nope\" not found for this restaurant | Price \"abc\" must be a number above 0" } ],
    "created": [],
    "updated": []
  }
}
```

`action` is `create` or `update`. `row` is the Excel row number. Several problems in one row are separated by ` | `, so show each on its own line.

Import: same shape, with `created` and `updated` filled (`{ row, id, name }`) and `ok` empty.

**Template belongs to one account.** A template downloaded by another restaurant / store is rejected with HTTP 400:
`This template was downloaded for "<name>". ...`. Show `message` as it is. Always upload the file made from the app's own "Download template".

A wrong file (no file, no rows, over 500 rows) returns HTTP 400 with `message`.

## Excel columns (for in-app help text)

**Food:** Food Name, Description, Price, Food Type (dropdown), Category (dropdown), Variants, Image URL

- Variants: `Small:149:piece;Large:299:piece` (leave blank to use Price)
- Image URL: one direct link (jpg, jpeg, png, webp, gif), up to 8 MB. Optional for food.
- Unknown category = that row fails. Create the category first, then download the template again.
- Restaurant uploads and updates go to **admin approval**, same as single add / edit.

**Seller:** Product Name, Description, Brand, Category Path (dropdown), Tags, Price, Sale Price, Stock, Variant Label, Image URLs, Variants, Variant Image URLs

- Image URLs: up to 3, separated by commas. At least one is required for a new product.
- Variants: `Name:Price:SalePrice:Stock;...`; Variant Image URLs: one group per variant separated by `|`.

**When updating an existing item:** a blank cell keeps the current value.
