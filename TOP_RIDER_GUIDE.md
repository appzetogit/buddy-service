# Top Rated riders get orders first (Food and Marketplace)

**Off by default.** Turn it on in Admin > Food (or Marketplace) > **Top Rated Riders**, tick
"Give orders to Top Rated riders first" and save. One setting is shared by Food and Marketplace.

## What happens on a new order

1. All Top Rated riders who are online and within the radius of the restaurant / shop get the offer together.
2. The first one to accept gets the order.
3. If nobody accepts within the wait time, or all of them decline, the normal dispatch starts (nearest riders first).
4. If no Top Rated rider is nearby, the normal dispatch starts at once.

## Who is Top Rated

- Riders the admin marks on the Top Rated Riders page, and
- riders whose rating and number of ratings reach the automatic rule.

## Settings

| Setting | Default | Allowed |
|---|---|---|
| Radius | 5 km | 1 to 60 |
| Wait time | 30 seconds | 15 to 60 |
| Automatic: minimum rating | 4.5 | 0 to 5 (0 = automatic off) |
| Automatic: minimum number of ratings | 10 | 1 or more |

Cash limit, order capacity and gig booking rules apply to Top Rated riders too.

## Admin API

Under `/api/v1/food/admin` and the same paths under the Marketplace admin routes.

- `GET /top-riders?search=&only=top`
- `PUT /top-riders/settings` : `{ enabled, radiusKm, waitSeconds, autoMinRating, autoMinRatings }`
- `PATCH /top-riders/:id` : `{ "topRated": true }`

## Limits

- A rider who is Top Rated by the automatic rule cannot be excluded one by one.
- A Top Rated rider can still accept after the wait time, until someone else accepts.
- Return pickups are not covered.
- If the server restarts during the wait, the stuck-order check re-sends the order (it can take a little longer).
