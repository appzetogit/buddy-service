# Flutter Guide — 5-Minute "Driver Arriving Soon" Push & In-App Notifications

Applies to **User Flutter App** across **Food**, **Quick Commerce (QC)**, **Taxi Ride**, and **Taxi Parcel**.

---

## 1. How It Works (Server-Driven)

Whenever a driver/rider emits a live GPS location update:
- **Food & Quick Commerce:** via Socket.IO `update-location` (when order is `picked_up` / `out_for_delivery` / `reached_drop`)
- **Taxi Ride & Parcel:** via Socket.IO `ride:driver-location:update` or REST `POST /api/v1/taxi/delivery/rides/:rideId/location`

The backend (`arrivingSoon.service.js`) calculates the server-side ETA from the driver's live location to the target destination.  
**Once ETA ≤ 5 minutes**, the server sends **both** (deduplicated so it fires **only once** per order/leg):

1. **Firebase Push Notification (FCM)** — works when app is in background or killed.
2. **Socket.IO In-App Event (`driver:arriving_soon`)** — works immediately when user is inside the app.

---

## 2. Module-Specific Notification Messages

| Module | `data.module` | Trigger Leg | Sample Title & Body |
|---|---|---|---|
| **Food** | `food` | Rider heading to customer drop | **Food Order Arriving in ~3 mins!**<br>Your Buddy delivery partner is ~3 mins away with your food order. Please be ready to receive your order and attend the rider's call. Thank you for ordering with Buddy! |
| **Quick Commerce** | `quick_commerce` | Rider heading to customer drop | **Order Arriving in ~4 mins!**<br>Your Buddy delivery partner is ~4 mins away with your Quick Commerce order. Please be ready to collect your items and attend the rider's call. Thank you for shopping with Buddy! |
| **Taxi Ride** | `taxi_ride` | Driver heading to user pickup | **Captain Arriving in ~3 mins!**<br>Your Buddy captain is ~3 mins away from your pickup point. Please be ready at the pickup location and attend the driver's call. Thank you for riding with Buddy! |
| **Taxi Parcel (Pickup)** | `taxi_parcel_pickup` | Rider heading to pickup stop | **Parcel Rider Arriving in ~4 mins!**<br>Your Buddy parcel partner is ~4 mins away from pickup. Please keep your parcel ready and attend the rider's call. Thank you for choosing Buddy! |
| **Taxi Parcel (Drop)** | `taxi_parcel_drop` | Rider heading to final drop | **Parcel Arriving in ~2 mins!**<br>Your Buddy parcel partner is ~2 mins away from the drop location. Please be ready to receive the parcel and attend the rider's call. Thank you for choosing Buddy! |

---

## 3. Firebase Push Notification (FCM) Payload

When `FirebaseMessaging.onMessage` (foreground) or `onMessageOpenedApp` (background tap) fires:

```json
{
  "notification": {
    "title": "Food Order Arriving in ~3 mins!",
    "body": "Your Buddy delivery partner is ~3 mins away with your food order. Please be ready to receive your order and attend the rider's call. Thank you for ordering with Buddy!"
  },
  "data": {
    "type": "arriving_soon",
    "module": "food",
    "orderId": "6910abc...",
    "etaMinutes": "3"
  }
}
```

### Routing on Tap (`data.type == "arriving_soon"`):
- `module == "food"` → Navigate to **Food Order Tracking** (`orderId`)
- `module == "quick_commerce"` → Navigate to **Quick Commerce Order Tracking** (`orderId`)
- `module == "taxi_ride"` → Navigate to **Ride Tracking** (`rideId = orderId`)
- `module == "taxi_parcel_pickup"` / `"taxi_parcel_drop"` → Navigate to **Parcel Tracking** (`rideId = orderId`)

---

## 4. Socket.IO In-App Event (`driver:arriving_soon`)

Listen on the user's Socket.IO connection (already auto-joined to `user:<userId>`, `tracking:<orderId>`, and `ride:<rideId>`):

### Event Payload
```json
{
  "type": "arriving_soon",
  "module": "taxi_parcel_drop",
  "orderId": "6910abc...",
  "etaMinutes": 3,
  "title": "Parcel Arriving in ~3 mins!",
  "body": "Your Buddy parcel partner is ~3 mins away from the drop location. Please be ready to receive the parcel and attend the rider's call. Thank you for choosing Buddy!",
  "sentAt": "2026-12-10T11:50:00.000Z"
}
```

### Flutter Example
```dart
socket.on('driver:arriving_soon', (data) {
  final title = data['title'] ?? 'Arriving Soon!';
  final body = data['body'] ?? 'Your Buddy partner is arriving shortly.';
  // Show a prominent top SnackBar / Flushbar / In-App Banner
  showArrivingSoonBanner(title: title, body: body, module: data['module'], orderId: data['orderId']);
});
```

---

## 5. Checklist for Flutter Integration
1. Ensure user FCM token is registered on login (`POST /api/v1/food/notifications/token` or platform token endpoint).
2. Listen to `driver:arriving_soon` on Socket.IO for instant in-app banner when the user is watching the tracking screen.
3. Handle `data['type'] == 'arriving_soon'` in FCM `onMessage` & `onMessageOpenedApp` for background/foreground push handling.
4. No extra polling or client-side ETA timer is required — the backend triggers it automatically and deduplicates it once per leg.
