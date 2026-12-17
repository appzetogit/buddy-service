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

The admin can also put a fully approved partner **back on hold** at any time, even with every
document present. Running orders continue; only new orders stop. So `docsHold` can become true later,
and `pending` can be empty while `docsHold` is true.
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
2. If `docsHold` is true, show a banner. With items in `pending`: "Upload pending documents. Customers cannot see you until admin gives final approval." With `pending` empty: "Your account is on hold by admin." (Driver: say "You cannot take new orders".)
   If `docsHold` is false but `pending` has items, only remind them to upload; do not block anything.
3. List `items` with a tick for `done`, and an Upload button for the others.
4. Driver app: going online or accepting an order now returns `403` with a message about pending
   documents. Show that message and open the checklist.
5. Push notifications: `data.type = "full_approved"` (remove the banner) and
   `data.type = "account_on_hold"` (show it). Reload the checklist on both.
   Driver app: on hold, keep any running order on screen; do not force the driver offline.
6. Driver onboarding (`PATCH /driver/onboarding/vehicle-food` and `vehicle-taxi`): send `rcUrl` when
   the driver has an RC photo. Leaving the field out keeps the saved one.
