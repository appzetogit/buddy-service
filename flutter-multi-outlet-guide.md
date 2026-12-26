# Restaurant app: multi-outlet (one owner phone, many outlets)

An owner with several outlets (A, B, C, D) logs in **once** with the **main restaurant's phone** and sees all outlets in one app.
Each outlet is a normal restaurant on the backend (own name, menu, timings, on/off, ratings, commission). Only the login and the order list are shared.

**Customer app, rider app, taxi app: no change.** Each outlet shows as its own restaurant card.

Base URL: `/api/v1`. All calls below use the restaurant token (`Authorization: Bearer <accessToken>`). Responses look like `{ success, message, data }`.

## 0. Where it appears in the app (match the web panel)

- **Manage outlets** menu item in the "Outlet" section of the menu/drawer (always visible, also for an owner with one outlet, because that is where "Add outlet" lives).
- **Outlet switcher** at the top of the drawer / app bar. Show it only when `GET /outlets` returns 2 or more outlets. Entries: "All outlets" + each outlet (dot: green = accepting, grey = off, amber = pending approval) + "Manage outlets".
- **Outlet tag** on every order card / new-order popup / order details, shown only for owners with 2+ outlets (use `restaurantName` of the order).
- Manage outlets screen: list with ON/OFF per outlet, "Open" (= switch), "Close all / Open all", "Add outlet", "Copy menu from → to".

## 1. Login: no change

`POST /auth/restaurant/verify-otp` is unchanged. If the phone belongs to an outlet, the backend logs the owner into the **main** restaurant. The token's `userId` is the **active outlet id**.
Login also saves the device FCM token on **every** outlet of the owner, so new-order pushes for all outlets reach this phone.

## 2. Outlets

| Call | Purpose |
|---|---|
| `GET /food/restaurant/outlets` | List: `data.outlets[] = { id, name, status, isAcceptingOrders, isMain, isActive, address, profileImage }`. `isActive` = the outlet the token currently works in. |
| `POST /food/restaurant/outlets/switch/:id` | Switch the working outlet. Returns **new** `{ accessToken, refreshToken, user }`. |
| `POST /food/restaurant/outlets` | Add outlet. Body `{ restaurantName, addressLine1?, area?, city?, state?, pincode?, location? }`. Owner data, documents, bank and zone are copied from the main restaurant. Status is `pending` until admin approves. |
| `PATCH /food/restaurant/outlets/:id/availability` | Outlet on/off. Body `{ isAcceptingOrders: bool }`. |
| `PATCH /food/restaurant/outlets/availability` | All outlets on/off. Body `{ isAcceptingOrders: bool }`. `data.results[] = { id, ok, message? }` (an outlet that cannot go online is reported, not failed). |
| `POST /food/restaurant/outlets/copy-menu` | Body `{ fromRestaurantId, toRestaurantId }`. Copies dishes (same-name dishes are skipped). `data = { copied, skipped }`. |

Errors: `403` if an id is not one of the owner's outlets; `400` with a message for validation (empty name, duplicate outlet name, main restaurant not approved yet).

## 3. Switching outlet in the app

1. Call `switch/:id`.
2. Replace the stored `accessToken` and `refreshToken` with the new ones. Keep the old user session only if the call fails.
3. Clear any cached profile / menu / timings and reload the screens. Every existing API (menu, foods, timings, finance, profile, availability, dashboard) works on the **active outlet**, exactly as before.
4. Reconnect the socket (the new token has the new outlet id).

Token refresh keeps the active outlet. Show the active outlet name in the app bar and a switcher (bottom sheet) listing `GET /outlets`.

## 4. Orders (combined view)

`GET /food/restaurant/orders?outlet=all&page=1&limit=50` returns orders of **all** outlets in one list. Without `outlet=all` it returns only the active outlet (old behaviour).
Every order already has `restaurantId` and `restaurantName`: show the outlet name as a tag on the order card, the new-order popup, order details and the printed KOT.

Order actions need **no change**: `GET /orders/:orderId`, `PATCH /orders/:orderId/status`, `POST /orders/:orderId/prep-time`, `/pickup-complete`, `/resend-notification`, `/delay`, `/kot`, `/invoice`. Call them with the current token even if the order belongs to a sibling outlet; the backend runs the action as that outlet. An order that is not one of the owner's outlets is rejected as before.

Suggested UI: the orders screen has a filter "All outlets / A / B / C / D". "All" calls `outlet=all`. A single outlet can use the same list and filter on `restaurantId` on the client.

## 5. Realtime and push

- Socket: on connect the backend auto-joins the rooms of **all** outlets of the owner. Events keep the same names and payloads; each event carries the outlet's `restaurantId`/`restaurantName`.
- `join-restaurant` accepts any of the owner's outlet ids.
- FCM: pushes for any outlet arrive on the same device. Put the outlet name in the notification title/body on the app side (it is in the payload as for single outlets).

## 6. Per-outlet on/off and timings

- On/off: Manage outlets screen with a switch per outlet (`PATCH /outlets/:id/availability`) and "Close all" / "Open all".
- Opening/closing hours (`/outlet-timings`) are per outlet: switch to the outlet first, then edit, as today.

## 7. Add outlet screen

Name (required). Address defaults to the main restaurant's address. After submit show "Sent for admin approval". Pending outlets appear in the list with `status: "pending"`, cannot be turned on, and start receiving orders after admin approves (admin also sets that outlet's commission).

## 8. Outlets created by admin (no app change)

Admin adds an outlet from the restaurant's Actions menu ("Add new outlet"). Admin enters only the outlet's **name, profile image, menu images and opening/closing hours**. Everything else (owner, login phone, address/location, zone, documents, bank, cuisines, preparation time, veg type) is copied from the main restaurant. The outlet is approved at once and appears in `GET /food/restaurant/outlets` for the owner. Admin sets each outlet's commission separately.

The owner-side `POST /food/restaurant/outlets` also accepts the same optional fields (`profileImage`, `menuImages`, `outletTimings`); the app may send them, or send only `restaurantName` and let the owner edit images/hours after switching to the outlet.

## 9. Owner onboarding: "Other outlets" (optional)

At the last onboarding step (documents/bank) the owner may list more outlets by **name**. Save them before or after `/onboarding/submit`, while the restaurant is not yet approved:

`PUT /food/restaurant/outlets/planned` with `{ "outlets": ["Outlet B", "Outlet C"] }` (names only, up to 20; send `[]` to clear). It is ignored once the restaurant is approved.

When admin approves the restaurant, these outlets are created automatically (approved), copying owner, address, zone, documents, bank, cuisines, pictures and opening hours from the main restaurant. After approval the owner can edit each outlet's pictures/hours (switch to the outlet) and add more with `POST /food/restaurant/outlets`.

## 10. Outlet approval, rejection, remove (latest behaviour)

- `GET /outlets` items now include `status` (`approved` | `pending` | `rejected`) and `rejectionReason` (when rejected). Show "Waiting for admin approval" / "Rejected: <reason>".
- `POST /outlets/switch/:id` returns **400 "This outlet is not approved yet"** for pending/rejected outlets. In the app, disable "Open" / the switcher entry for them. (Never log the owner into a rejected outlet: it would show that outlet's onboarding screen.)
- `DELETE /food/restaurant/outlets/:id` removes an outlet that is **pending or rejected** (not the main one, not an approved one). Show a "Remove" button for those, so a rejected outlet can be re-submitted.
- **Add outlet screen** (replace the name-only box): outlet name*, profile image*, menu images*, weekly opening hours*. Upload images with the usual media upload, then `POST /outlets` with `{ restaurantName, profileImage, menuImages, outletTimings }`. Everything else is copied from the main restaurant. Submit button text: "Submit for approval".
- Admin sees such outlets in the joining-requests list tagged "Outlet of <main restaurant>".

## 11. Fix a rejected outlet (do NOT show the full onboarding)

When admin rejects an outlet the owner must fix only what they entered (name, pictures, hours), never the restaurant onboarding.

- `GET /food/restaurant/outlets/:id` returns `{ id, restaurantName, profileImage, menuImages, outletTimings, status, rejectionReason }` to prefill the form.
- `PUT /food/restaurant/outlets/:id` with `{ restaurantName, profileImage?, menuImages?, outletTimings? }` (image fields are URLs; upload new files first, keep old URLs). Works for `rejected` or `pending` outlets only; the outlet goes back to `pending` and the rejection reason is cleared.
- In Manage outlets show **"Fix & resubmit"** on a rejected outlet (opens the same form as Add outlet, with the admin's reason in a red box on top) and "Edit" on a pending one, plus "Remove".

## Notes

- One bank account for the brand: the outlet copies the main restaurant's bank details when created. Wallets, earnings and withdrawals stay per outlet (switch outlet to see/withdraw).
- Not done on the backend yet: one combined earnings/withdrawal screen for all outlets, and rider batch-pickup across outlets at the same address.

## 12. New-order alerts must cover every outlet

Whichever outlet is switched on, the app must fetch the "new / waiting for accept" orders with `GET /food/restaurant/orders?outlet=all` (when the owner has 2+ outlets). If it only asks for the active outlet, a new order of another outlet disappears from "New orders" after switching. Accept / reject still works for any outlet's order (backend resolves the outlet from the order). Show the outlet name on each card. Nothing is ever auto-accepted by the server.
