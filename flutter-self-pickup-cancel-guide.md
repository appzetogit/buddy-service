# Flutter (user app): self-pickup order cancel

## Rule

Self-pickup order (`fulfillment == "pickup"`) me restaurant ke **accept karte hi user cancel nahi kar sakta**.

Delivery order, restaurant app aur driver app me **koi badlav nahi**.

## Cancel button kab dikhana hai

```dart
const acceptedStates = ['accepted', 'preparing', 'ready', 'picked_up'];

final status = order['orderStatus'];
final pickupAccepted = order['fulfillment'] == 'pickup' &&
    (order['pickups'] as List? ?? [])
        .any((p) => acceptedStates.contains(p['status']));

final showCancel =
    (status == 'created' || status == 'scheduled') && !pickupAccepted;
```

## Button turant kaise hate

1. Socket event `order_status_update` aane par `orderStatus` (aur `pickups`) update kijiye aur rule dobara lagaiye.
2. App background se wapas aaye ya push notification khule, to order dobara fetch kijiye.
3. Cancel dialog khula ho aur order accept ho jaye, to dialog band kar dijiye.

## API

`PATCH /api/v1/food/orders/:orderId/cancel` (body `{ "reason": "..." }`)

Accept ke baad self-pickup order par **400** aayega:

`The restaurant has accepted your order. It can no longer be cancelled.`

Ye message user ko dikhaiye aur order dobara fetch kijiye.

## Test

- [ ] Self-pickup order banaiye: accept se pehle Cancel button dikhe aur cancel ho.
- [ ] Naya self-pickup order, restaurant accept kare: button turant hat jaye.
- [ ] Delivery order pehle jaisa chale.
