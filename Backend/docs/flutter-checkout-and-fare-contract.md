# Flutter Guide — Food, Quick Commerce & Taxi Checkout / Fare Contracts

## 1. Quick Commerce Checkout Preview (`POST /api/v1/quick-commerce/checkout/preview`)
- Always pass customer `latitude` and `longitude` (top-level `latitude`/`longitude` or inside `address`).
- Backend now ignores missing/zero coordinates instead of falling back to `(0, 0)`, and reads `address.latitude`/`address.longitude`/`address.location.coordinates` automatically.

### Sample Request
```json
{
  "latitude": 22.7533,
  "longitude": 75.8937,
  "deliverySpeedOptionId": "speed-1"
}
```

### Sample Response (`result`)
- `subtotal`, `discount`, `deliveryFee`, `packagingFee`, `platformFee`, `gst`, `total`
- `distanceKm`, `deliveryFeeBreakdown` (`baseFee`, `fee`, `deliveryBoyFee`)

> If **COD Advance** is enabled in Admin, `POST /api/v1/quick-commerce/orders` returns `requiresPayment: true`, `checkoutId`, `cod: { percent, advanceAmount, remainingAmount }`, and `razorpay` order details. Complete Razorpay verification via `POST /api/v1/quick-commerce/checkout/verify-payment` before showing Order Confirmed.

---

## 2. Food Checkout (`POST /api/v1/food/orders/calculate` & `POST /api/v1/food/orders`)
- `total = subtotal + tax + packagingFee + deliveryFee + platformFee - discount - deliveryDiscount + tip`
- If Admin has enabled **COD Advance**, `POST /api/v1/food/orders` with `paymentMethod: "cod"` returns:
  - `requiresPayment: true`, `checkoutId`, `codAdvance: { total, percent, advanceAmount, remainingAmount }`, `razorpay`
  - Verify via `POST /api/v1/food/orders/verify-payment` to finalize the order.

---

## 3. Taxi Ride & Parcel Booking (`POST /api/v1/taxi/rides`)
- Pass `pickup: [lng, lat]`, `drop: [lng, lat]`, `vehicleTypeId`, `paymentMethod`, and quoted `fare`.
- Backend now computes and enforces the zone/vehicle tariff fare (`SetPrice`) when `fare <= 0` or under-quoted, and rejects `₹0` non-bidding bookings (`HTTP 400`).

### Sample Request
```json
{
  "vehicleTypeId": "<vehicle_id>",
  "pickup": [75.8555, 22.7186],
  "drop": [75.8937, 22.7533],
  "pickupAddress": "Rajwada, Indore",
  "dropAddress": "Vijay Nagar, Indore",
  "paymentMethod": "cash",
  "bookingType": "ride",
  "fare": 85
}
```
