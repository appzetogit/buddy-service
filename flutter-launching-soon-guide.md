# Flutter: "Launching Soon" gate (customer app only)

The admin can hold customers on a "Launching Soon" screen from the admin panel
(Food admin -> Customer management -> **Launching Soon**). This is for the **customer app only**.
Driver, seller and restaurant apps do nothing and are never affected.

If your customer app is just a WebView around the website, nothing is needed: the web app already
shows the screen. This guide is for a native customer app.

## Admin modes
| Mode | Who is held on the screen |
|---|---|
| `off` | nobody |
| `new_users` | customers who **registered after** the admin switched this on. Customers who already had an account use the app normally. A visitor who is not logged in can still browse and register; after login / registration the screen appears. |
| `all_users` | every customer, old and new, and visitors who are not logged in |

Switching it off frees everybody (old and new) again, within about a minute.

## API
```
GET /api/v1/launching-soon
Authorization: Bearer <customer access token>      (optional - send it when logged in)
```
Response (always HTTP 200):
```json
{ "success": true, "data": { "blocked": false } }
{ "success": true, "data": { "blocked": true, "title": "Launching Soon", "message": "We're getting everything ready...",
  "launchDate": "2027-01-01", "userNumber": 300 } }
```
`launchDate` (`YYYY-MM-DD`, set by the admin) and `userNumber` (this customer is our Nth registered
user) can be null: hide that part then. Also hide a date that has passed.
The server decides per customer, so just show the screen when `blocked` is true. Do not cache the
answer for long and do not decide anything from the mode yourself.

## When to call it
1. App start (and when the app returns to the foreground).
2. **Right after login or registration succeeds** (a new customer is held at this moment).
3. Every ~60 seconds while the app is open, so an admin switch-off lets a held customer in without a restart.
4. If the call fails (network, 5xx), **let the customer in** (fail open); try again later.

## What to do when `blocked` is true
- Replace the whole app navigation with one full-screen "Launching Soon" page. No bottom bar,
  no back navigation to the app (clear the route stack).
- Show `title` and `message` from the response (they are set by the admin).
- Keep polling (point 3). When `blocked` turns false, go to the normal home screen.
- Logged-in customers get a "Log out" button (clear tokens, go to the login screen) so they can
  switch to another number. Logging in with a number that is not held opens the app normally.

## Screen design (matches the web app)
- Full-screen diagonal gradient, green -> teal (`#059669` -> `#16A34A` -> `#0F766E`), white text.
- Two soft blurred circles in the corners for depth.
- Centre: a 112 dp round white 15 % circle with a rocket icon (56 dp) that gently bounces.
- Small pill label "COMING YOUR WAY" (uppercase, letter-spaced), then the title (36-48 sp, weight 900)
  and the message (16-18 sp, white 85 %).
- Three small white dots pulsing one after the other under the message.
- Bottom: outlined pill button "Log out" (only when logged in).

## Notes
- Only the customer app calls this endpoint. The API does not block ordering by itself; the gate is
  the screen, so do not let the held customer reach any other screen.
- A taxi-only login is not recognised by this endpoint (it does not know taxi accounts), so
  `new_users` does not hold taxi-only customers. `all_users` holds everyone.

## Check
1. Admin sets "All customers": the app shows the screen, also before login.
2. Admin sets "New customers only": an existing customer opens the app normally; a number that
   registers now is shown the screen right after OTP; a visitor can still browse and reach the signup.
3. Admin sets "Off": within a minute the held customer lands on the home screen.
