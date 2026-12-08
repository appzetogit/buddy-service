# Driver app (Flutter): Top Rated riders get orders first

The server decides who gets an order. **No new API or screen is needed.** One change: the offer countdown.

## Countdown

The offer now carries `offerTimeoutSec`:

- socket events `new_order` and `new_order_available`: number
- FCM data message (`type = new_order`): string

For a Top Rated first offer it is the admin's wait time (15 to 60 seconds, default 30). Use it instead of a fixed 60.

```dart
int offerSeconds(Map<String, dynamic> data) =>
    int.tryParse('${data['offerTimeoutSec'] ?? ''}') ?? 60;
```

Use this value for the ringing card timer, in the foreground screen and in the background / killed-app
notification handler (and its auto-dismiss time).

## Keep as it is

- Accept and decline use the same APIs.
- Close the offer card on `order_claimed` / `order_taken`.
- The same order can ring again for a rider who did not answer, if it is offered again. Show it as a new offer.

## Test

1. Admin turns the feature on and marks one test rider as Top Rated.
2. Place an order near two online riders: only the Top Rated one rings, timer shows 30.
3. Let it expire: the other rider rings.
