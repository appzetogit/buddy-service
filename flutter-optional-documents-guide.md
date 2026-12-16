# Flutter: all partner documents are optional (restaurant, seller, driver)

No document (number, expiry date or photo) is required any more, including **FSSAI** and **Aadhaar**.
Remove the "required" checks and `*` marks from the apps, and keep Next / Submit enabled when they are empty.
If the user does fill a value, keep validating its format. No endpoint or field name changed.

## Restaurant app
Optional: FSSAI number / expiry / photo, PAN number / name / photo, GST number / legal name / address / photo
(also when "GST registered" is on).
Do not send a file part for a photo that was not picked. Send empty text fields as `""`.

## Seller app
Optional: PAN, GST number / legal name, FSSAI number / expiry / photo, shop licence number / expiry / photo.

## Driver app
`PUT`/`POST` onboarding KYC (same endpoint as before) accepts empty values:

| Field | Format, only if filled |
|---|---|
| `aadhaar.number`, `aadhaar.documentUrl`, `aadhaar.backDocumentUrl` | 12 digits |
| `drivingLicense.number`, `drivingLicense.documentUrl` | licence number |
| `pan.number`, `pan.documentUrl` | `ABCDE1234F` |

A number without a photo, or a photo without a number, is accepted. Submit no longer asks for Aadhaar or a PAN photo.

## Still required (not documents)
Name, phone, address / location, bank or UPI details, vehicle details, restaurant profile and menu photos,
the driver's selfie, and accepting the partner terms.

Admin still approves every new partner, so check documents there before approving.
