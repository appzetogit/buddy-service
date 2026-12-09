# Taxi: the rider cannot cancel once a driver has accepted

Applies to rides and parcels, ride now and scheduled.

| Stage | Can the rider cancel? |
|---|---|
| Searching for a driver (nobody accepted) | Yes, as before |
| Driver accepted, arriving, trip started | **No** |
| Completed | No (as before) |

Not changed:
- Cancelling while searching (cancel button, back button, "Try Another Vehicle", "Schedule Instead") works as before.
- Automatic cancels by the system ("no driver found", outstation / scheduled expiry) work as before.
- Admin can still cancel any trip from the Trips page. Use this when a driver never arrives.

## Backend

`PATCH /api/v1/taxi/rides/:rideId/cancel` now answers **409** when a driver is already on the ride:

```json
{ "success": false, "message": "A driver has already accepted this ride, so it can no longer be cancelled.",
  "details": { "code": "DRIVER_ALREADY_ACCEPTED" } }
```

The check is one atomic update (`status = searching` and no driver), so a driver accepting at the same moment as the
rider's tap always wins and the ride is never half-cancelled. No cancellation fee is taken in this case.

**Booking another ride is not a way round it.** `POST /api/v1/taxi/rides` (a ride now) used to cancel the rider's
current ride silently. If that ride already has a driver, it now answers **409**:

```json
{ "success": false, "message": "You already have a ride with a driver. Please complete it before booking another.",
  "details": { "code": "ACTIVE_RIDE_EXISTS", "rideId": "..." } }
```

A scheduled ride booked ahead does not count until it is due. A ride older than 24 hours is treated as stuck and may
be replaced, so a rider is never locked out for good.

Code: `cancelRideByUser` in `taxi/services/dispatchService.js`, `clearUserActiveRideIfPresent` and `hasDriverAccepted` in
`taxi/services/rideService.js`.

## Web app

- Searching screen (ride and parcel): the cancel button shows only while searching, not on the "driver found" card.
- Tracking screen (ride and parcel): the Cancel button is replaced by "Cancellation is not available once a driver has accepted."
- If a driver accepts at the moment the rider taps cancel, the app stays on the ride and shows the message instead of going home.

## Check

1. Book a ride, cancel while searching: cancelled.
2. Book a ride, let a driver accept: no cancel button on the searching or tracking screen.
3. Call the cancel API for that ride: 409 `DRIVER_ALREADY_ACCEPTED`, ride unchanged.
4. With that ride active, book another ride: 409 `ACTIVE_RIDE_EXISTS`.
5. Admin Trips: cancelling the ride still works.
