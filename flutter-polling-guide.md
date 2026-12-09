# Flutter: cut the polling (rider / driver app)

Server load is now dominated by the rider app. In the live nginx log, every online rider calls these GETs on a timer:

`food/delivery/orders/available`, `food/delivery/orders/active`, `taxi/delivery/rides/available|current|scheduled`, `quick-commerce/delivery/orders/available|current`, `quick-commerce/delivery/returns/available|current`

That is about 9 requests per cycle per rider. With 2,000 riders online and an 8 s cycle it is roughly 2,000 requests/second.

## What to change (no flow change)

1. **Socket connected -> poll slowly.** Offers and trip updates already arrive on the socket. While the socket is connected poll every **30-45 s**; if it is disconnected keep **8 s**. (The web rider app already does this.)
2. **Pause when the app is in the background** or the rider is **offline** (no polling at all).
3. **Only poll what the rider can take.** If a rider has an active trip, stop polling `available` for that service. Poll `taxi/*` only if the rider has Taxi enabled, `quick-commerce/*` only if QC is enabled, etc. (the profile has the enabled services).
4. **Stagger and jitter.** Do not fire all endpoints in the same second; add 0-3 s random delay per cycle so thousands of riders do not hit the server together.
5. **Back off on errors.** On HTTP 429 or 5xx wait 15-30 s (honour `Retry-After` if present) before the next cycle; never retry immediately.
6. **Location:** send the location on the socket (`update_location`) and use the HTTP location call only as a fallback every 15-20 s.
7. **Socket reconnect:** use backoff with jitter (2 s start, 30 s max), not a fixed short delay.

Backend notes: the poll GETs are now served by a separate pool, so they no longer slow orders and logins; the rate limit for rider routes is unchanged (rider polling is exempt).
