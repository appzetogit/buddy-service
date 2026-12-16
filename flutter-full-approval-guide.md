# Limited approval and Full Approve (Restaurant, Seller, Driver apps)

## What changed

When the admin approves a partner whose legally required document is missing, the account gets
**limited approval** (`docsHold: true`):

| Partner | Can do | Cannot do until Full Approve |
|---|---|---|
| Restaurant | Log in, add categories and items | Appear to customers, receive orders |
| Seller | Log in, add categories and products | Appear to customers, receive orders |
| Driver | Log in, see the app | Go online, receive or accept orders and rides |

Only the admin lifts the hold. Uploading the document does **not** lift it automatically.
Partners approved before this change are not affected.

Required documents: Restaurant: FSSAI. Seller: shop licence (plus FSSAI for food categories).
Driver: Aadhaar, driving licence, vehicle RC.

## APIs

Base: `/api/v1`, with the app's usual Bearer token.

| App | Get checklist | Upload one document |
|---|---|---|
| Restaurant | `GET /food/restaurant/verification` | `PUT /food/restaurant/verification/:key` |
| Seller | `GET /seller/verification` | `PUT /seller/verification/:key` |
| Driver | `GET /food/delivery/verification` | `PUT /food/delivery/verification/:key` |

### Response (both calls)

```json
{
  "success": true,
  "data": {
    "id": "665...",
    "approved": true,
    "docsHold": true,
    "percent": 33,
    "pending": ["Vehicle RC"],
    "items": [
      {
        "key": "rc",
        "label": "Vehicle RC",
        "required": true,
        "done": false,
        "needsNumber": false,
        "needsImage": true,
        "number": "",
        "image": ""
      }
    ]
  }
}
```

Keys: restaurant `fssai`, `pan`, `gst`; seller `shopLicense`, `fssai`, `pan`, `gst`;
driver `aadhaar`, `drivingLicense`, `rc`, `pan`, `insurance`.

There is no medical licence in the seller checklist (Quick Commerce has no medical sellers). Draw the
list from `items` as returned; do not hard-code the rows. Seller `pan` and `gst` are number only
(`needsImage: false`), driver `rc` and `insurance` are photo only (`needsNumber: false`).

### Upload

1. Upload the image with the existing `POST /uploads/image` (multipart field `file`) and take `data.url`.
2. Send it:

```json
PUT .../verification/fssai
{ "number": "12345678901234", "url": "https://.../fssai.jpg" }
```

Send `number` only when `needsNumber`, and `url` only when `needsImage`.

Errors:
- `400`: wrong number format, or number / photo missing. Show `message`.
- `409`: the document is already on file and the account is live. Only admin can change it.

## What the app should do

1. Call the checklist on app start and on the home screen (and on pull to refresh).
2. If `docsHold` is true, show a banner: "Upload pending documents. Customers cannot see you until admin gives final approval." (Driver: "You cannot take orders until admin gives final approval.")
3. List `items` with a tick for `done`, and an Upload button for the others.
4. Driver app: going online or accepting an order now returns `403` with a message about pending
   documents. Show that message and open the checklist.
5. Push notification with `data.type = "full_approved"`: reload the checklist and remove the banner.
6. Driver onboarding (`PATCH /driver/onboarding/vehicle-food` and `vehicle-taxi`): send `rcUrl` when
   the driver has an RC photo. Leaving the field out keeps the saved one.
