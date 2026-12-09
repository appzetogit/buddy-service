# User app (Flutter): no cancel after a driver accepts (taxi ride and parcel)

Base URL: `https://sooperbuddy.in/api/v1/taxi`. Rider calls need `Authorization: Bearer <token>`.

## Rule

| Ride state | Cancel button |
|---|---|
| `searching` (no driver yet) | Show |
| `accepted`, `arriving`, `started`, `ongoing`, `arrived` | **Hide** |
| `completed`, `cancelled` | Hide |

Use `status` / `liveStatus` of the ride (socket `rideAccepted`, `ride:status:updated`, or `GET` current ride).
As soon as `rideAccepted` arrives, or the ride has a `driverId`, remove every cancel entry point:

- the cancel button and the close (X) on the searching and "driver found" screens,
- the Cancel button on the tracking screen,
- the back button must not cancel (today it cancels while searching; once accepted it must just go back or stay),
- parcel searching and parcel tracking, the same way.

Show this text where the button was:

> Cancellation is not available once a driver has accepted.

## API

`PATCH /rides/{rideId}/cancel` body `{ "reason": "..." }`

- While searching: 200 as before.
- After a driver accepted: **409**

```json
{ "success": false,
  "message": "A driver has already accepted this ride, so it can no longer be cancelled.",
  "details": { "code": "DRIVER_ALREADY_ACCEPTED" } }
```

Handle 409 like this: do **not** clear the current ride and do **not** go to the home screen. Stay on the ride,
show `message`, and refresh the ride (the driver has accepted, so show the accepted screen).
This also happens when a driver accepts at the same moment the rider taps cancel.

`POST /rides` (book a ride now) when the rider already has a ride with a driver: **409**

```json
{ "success": false,
  "message": "You already have a ride with a driver. Please complete it before booking another.",
  "details": { "code": "ACTIVE_RIDE_EXISTS", "rideId": "665f..." } }
```

Open that `rideId` in the tracking screen. Do not create a second ride. (A scheduled booking made ahead is not blocked.)

## What stays the same

- Cancelling while searching, including "Try Another Vehicle" and "Schedule Instead" on the bidding screen.
- System cancels (`rideCancelled` socket event, "No driver accepted").
- The cancel reasons list (`GET /users/cancellation-reasons`) is still used by the cancel dialog while searching.

## Test

1. Book, cancel while searching: works.
2. Book, driver accepts: no cancel button anywhere, back button does not cancel.
3. Force the cancel API call after acceptance: 409 and the app stays on the ride.
4. Try to book again with an accepted ride: the app opens the existing ride.
