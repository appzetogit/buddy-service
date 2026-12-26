# Quick Commerce seller app: multiple outlets (one login)

One owner phone logs in as the **main seller**. Extra outlets are seller records linked to the main one (`parentSellerId`). Owner, bank, documents, zone and location are copied from the main seller. Each outlet has its own name, shop picture, opening hours, business categories, products, stock, orders and wallet.

All APIs: base `/api/v1/seller`, header `Authorization: Bearer <seller token>`. Response shape `{ success, message, result }` (the data is read from `result`, as the other seller APIs).

## 0. Where it appears in the app
- Login: unchanged (OTP of the main seller phone). An outlet is never a login target.
- Header: an **outlet switcher** (show only when `GET /outlets` returns 2 or more). Last item: "Manage outlets".
- Side menu / more: **Manage outlets** page (list, ON/OFF, Add outlet, Fix & send again, Remove, Copy products).
- Orders: one list with the orders of **all** outlets; every card shows its outlet name (`outletName`).

## 1. APIs
| Call | Use |
|---|---|
| `GET /outlets` | `{ outlets: [{ id, name, status, rejectionReason, isAcceptingOrders, isMain, isActive, address, shopImage, openingHours }] }`. `status`: approved / pending / rejected. `isActive` = the outlet the token works in. |
| `POST /outlets` (multipart) | Add outlet. Fields: `shopName` (required), `openingHours` (text like "9:00 AM - 9:00 PM", optional), `shopImage` (file, optional), `businessCategoryIds` (JSON list string, e.g. `["id1","id2"]`; leave out = same as main). Goes to admin approval (`pending`). Main store must be approved. |
| `POST /outlets/switch/:id` | Returns `{ accessToken, refreshToken, seller }` for that outlet. Replace the stored tokens, then reload the home. Refused for non-approved outlets ("This outlet is not approved yet"). |
| `PATCH /outlets/:id/availability` `{ isAcceptingOrders }` | ON/OFF of one outlet. |
| `PATCH /outlets/availability` `{ isAcceptingOrders }` | Close all / Open all. |
| `GET /outlets/:id` | For a pending/rejected outlet: `{ shopName, shopImage, openingHours, businessCategoryIds, status, rejectionReason }`. |
| `PUT /outlets/:id` (multipart) | Fix a rejected outlet (same fields as add). It goes back to `pending`. Only name, picture, hours and categories can change here. |
| `DELETE /outlets/:id` | Remove an outlet that is pending or rejected (never an approved one). |
| `POST /outlets/copy-catalog` `{ fromSellerId, toSellerId }` | Copies products to another outlet with **stock 0**; same-name products skipped. Returns `{ copied, skipped }`. |
| `PUT /outlets/planned` (multipart) | While onboarding (after the submit, before approval): other outlets of the owner. Fields: `outlets` = JSON string list `[{ "shopName", "openingHours", "businessCategoryIds": [] }]`; shop pictures as files `image_0`, `image_1`... (index in that list). Each outlet gets its own name, picture, hours and business categories in the onboarding screen. They are created (approved) when admin first approves the main store. |

## 2. Orders (important)
- `GET /orders?outlet=all` returns the orders of **every** outlet, newest first, each row has `outletId` and `outletName`. **Always use `outlet=all` when the owner has 2+ outlets, also for the new-order popup / ring.** If the app only asks for the active outlet, a new order of another outlet disappears after switching.
- Accept / reject / ready / prep-time / delay / invoice / KOT / resend-dispatch / returns work for **any outlet's order** with whichever outlet token is active (the server runs it as the right outlet). Use the same endpoints as today with the order id.
- Nothing is accepted automatically by the server because of a switch.

## 3. Realtime and push
- Socket: after login the server joins the seller socket to the rooms of **all** outlets. No extra join call.
- FCM: the device token is saved for all outlets of the owner (save it once, as today, with `/fcm-tokens/save`). Alerts of every outlet arrive on the same device.

## 4. Business categories per outlet
Each outlet has its own business categories (customers filter shops by them).
- Add / fix outlet: send `businessCategoryIds` (the list comes from `GET /business-categories` → `available`).
- After switching to an outlet, `GET/PUT /business-categories` act on that outlet.
- Default for a new outlet when not sent: the main store's categories.

## 5. Approval / rejection
- Owner-added outlet: `pending` until admin approves. Admin-added outlet is live at once.
- Rejected: `status = rejected` with `rejectionReason`. The owner fixes only name, picture, hours and categories (`PUT /outlets/:id`) and sends again. It does not open the full onboarding.
- A pending/rejected outlet cannot be opened (switch refused); show it greyed in the switcher with "pending/rejected".

## 6. Money and stock
- Products, stock, coupons, wallet, earnings and withdrawals are **per outlet** (switch to the outlet to see them). A combined earnings screen is not built.
- New outlet starts with no products: use Copy products or bulk upload while working in that outlet (admin bulk upload picks the outlet by seller id).

## 7. Admin (web only, nothing for the app)
Admin list shows "N outlets" on the main seller and "Outlet of X" on an outlet; Actions → "+ Outlet" adds an outlet (name, picture, hours; live at once).

## 8. Onboarding screen (Business profile step): "Other outlets (optional)"
Under the business categories, the owner can tap **Add outlet** as many times as needed. Each outlet block has: outlet name, shop picture, opens / closes time, and its own business categories (same category cards as above, from `GET /business-categories` -> `available`). Keep the list in the app while onboarding; after the final submit call `PUT /outlets/planned` once (multipart, see the table above). If the call fails the owner can add the outlets later from Manage outlets.
