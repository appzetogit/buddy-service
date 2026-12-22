# Security changes that touch the mobile apps

All of this is already live on the server. Nothing needs a new app release unless a point below says so.

## Every app
- **Uploads need login.** `POST /api/v1/uploads/image`, `/file`, `/video` now require the user's Bearer token. Send the
  token the app already uses for other calls. Without it the server answers `401`.
- **Wrong-code lock.** The drop OTP (food and quick commerce) and the taxi ride-start code lock for a few minutes after
  about 6 wrong tries and answer `429`. Show the message from the response.
- **Admin-only routes** (landing banners, finance, payment `/admin/*`) are closed to everyone except the admin panel.
- Browser CORS is now limited to the live site. Native apps send no `Origin` header and are not affected. A web view must
  load the app from `https://sooperbuddy.in` (or tell us the extra origin to allow).

## Customer app (food / quick commerce / taxi)
- **Profile phone:** changing the phone number through the profile update is refused (`400 Phone number cannot be changed here`).
  The phone is the login id; keep the field read-only.
- **Food chat** needs an `orderId` (except chats with admin). Always send it.
- **Ordering an item whose category is switched off** (by admin, or hidden by the restaurant) fails with
  `"<item>" is currently unavailable`. Refresh the cart when you see it.
- **Order list** (`GET /food/orders`) no longer contains internal fields (`riderEarning`, `platformProfit`,
  `platformRevenue`, `restaurantSettlement`, other riders in `dispatch.offeredTo`, `pickups[].pickupOtp`). If the app read any
  of them, switch to the normal fields.
- **Wallet top-up:** payments are only credited after a real gateway confirmation; a top-up is credited once.
- **Taxi PhonePe wallet top-up:** the transaction id must belong to the signed-in user, else `403`.
- **Quick-commerce guests:** the guest session id is now long and random (web does this already). A mobile app that makes
  its own id should use 16+ random bytes (hex), not a short or time-based value.

## Rider / driver app
- **Order accept (`PATCH /food/delivery/orders/:id/accept`) and active-order responses** no longer include the restaurant's bank,
  tax or push-token fields, and the customer is reduced to name, phone and picture. `platformProfit` / `platformRevenue` are removed.
- **Taxi - start ride:** `PATCH /taxi/rides/:rideId/status` with `status: "started"` now needs `otp` (the passenger's code) in the body,
  the same as `POST /taxi/delivery/rides/:id/start`. Without it: `400 Ask the passenger for the ride code`.
- **Taxi - the ride code is no longer sent to the driver** (`GET /taxi/rides/:id`, the `rideAccepted` socket event and the
  reminder `ride:state` event). The driver asks the passenger for it; do not show it on the driver screen.
- **Taxi fare:** a booking fare far below the tariff is raised to the tariff (with a promo code the floor is 10% of the tariff).

## Admin panel (web only)
- Sign-in is two steps: email + password, then a 4-digit code emailed to the admin. No app change.
