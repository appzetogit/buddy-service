# Bulk update of existing items (Flutter apps: Restaurant & Seller)

Backend is live. Only needed if the Flutter restaurant / seller app has the bulk-upload screen.

## New: download existing items (Excel, pre-filled)

| App | Endpoint (GET, returns .xlsx blob) |
|---|---|
| Restaurant | `/food/restaurant/foods/bulk-export` |
| Seller | `/seller/products/bulk-export` |

Same auth header as the existing `.../bulk-template` calls. Save the response bytes as `.xlsx` and open/share it.
Add a second button next to "Download template": **"Download existing items (to update)"**.

## What the file looks like
Same columns as the template, with every current item filled in, plus a **last column**:
- Restaurant file: `Item ID`
- Seller file: `Product ID`

Do not remove or change that column. Variants (food) / Variants + Variant Image URLs (seller) are filled in the same text format as the template.

## Upload (no API change)
Use the existing bulk-upload endpoint with the edited file.
- Row with Item/Product ID: that exact item is updated (so the name can be changed too).
- Row without ID: matched by name as before (new name = new item).
- Blank cell = keep the current value.
- ID not found / another item already has the new name: that row fails with a message; other rows still go through.
- Use the dry-run preview as before to check the file first.

Show this hint in the screen: "To change price etc. of items you already added, download existing items, edit, and upload the same file."
