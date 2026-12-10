# Flutter Guide — Parcel & Ride COD Payment Collection (Cash, Personal UPI & Company Razorpay QR/Link)

Applies to **Taxi Driver / Delivery Partner Flutter App** (and **User App** for in-app fare payment).

---

## 1. Overview

When a Parcel or Ride is booked as **Full COD (`paymentMethod: "cash"`)** or **COD with Advance (`cod.enabled: true`)**, the driver can collect the due amount (`amountToCollect`) at **Pickup** (from the **Sender**) or at **Drop** (from the **Receiver**) using **either**:

1. **Option 1 — Cash or Driver's Personal UPI (`cash` / `upi`)**
   - Money reaches the driver directly.
   - On completion, the server deducts the platform commission from the driver's wallet.
2. **Option 2 — Company Razorpay QR / Payment Link (`online`)**
   - Driver generates a Razorpay Payment Link from the server.
   - Driver displays the `shortUrl` as a **QR code** (or shares the link via WhatsApp/SMS) so **either the Sender or the Receiver** can pay online **without needing app login**.
   - Once Razorpay confirms `paid`, the server marks the ride `paymentMethod = "online"`, `collectedVia = "online"`, `paymentStatus = "paid"`, and credits `fare - commission` to the driver's wallet on completion.

> **Important:** The server calculates `amountToCollect = fare - advancePaid` automatically. Never compute the due amount client-side when creating the payment link.

---

## 2. Option 1 — Mark Cash or Personal UPI Collected

### Endpoint
```http
PATCH /api/v1/taxi/delivery/rides/:rideId/cash-collected
Authorization: Bearer <driver_token>
Content-Type: application/json
```

### Request Body
```json
{
  "collectedVia": "upi"
}
```
- `collectedVia`: `"cash"` (default) or `"upi"` (driver's personal UPI QR).
- Can be called at **Pickup** (when Sender pays) or at **Drop** (when Receiver pays).
- Alternatively, you can still pass `{ "collectedVia": "cash" | "upi" }` directly in `PATCH /api/v1/taxi/delivery/rides/:rideId/complete`.

### Response (`200 OK`)
```json
{
  "success": true,
  "message": "UPI payment marked as collected",
  "data": {
    "order": {
      "_id": "...",
      "paymentMethod": "cash",
      "amountToCollect": 80,
      "taxi": {
        "cashCollected": true,
        "collectedVia": "upi"
      }
    }
  }
}
```

---

## 3. Option 2 — Company Razorpay QR / Payment Link (Sender or Receiver)

### Step 1: Generate Payment Link / QR
```http
POST /api/v1/taxi/delivery/rides/:rideId/payment-link
Authorization: Bearer <driver_token>
Content-Type: application/json
```

### Request Body
```json
{
  "payerRole": "receiver"
}
```
- `payerRole`: `"sender"` or `"receiver"` (optional; defaults to `ride.parcel.cashPayer` for parcels, or `"sender"`).
- Reuses an existing active unpaid link for the same amount if the driver taps twice.

### Response (`201 Created` or `200 OK`)
```json
{
  "success": true,
  "message": "Payment link created",
  "data": {
    "paid": false,
    "status": "created",
    "paymentLinkId": "plink_Q1abcXYZ123",
    "shortUrl": "https://rzp.io/i/AbCdEf12",
    "amount": 80,
    "currency": "INR",
    "payerRole": "receiver",
    "order": { "...": "updated ride job payload" }
  }
}
```

### Step 2: Render QR & Share Link in Flutter
Use `qr_flutter` to render `shortUrl` as a scannable QR code on the driver's screen, and optionally `share_plus` / `url_launcher` to send `shortUrl` via WhatsApp/SMS:

```dart
QrImageView(
  data: shortUrl,
  version: QrVersions.auto,
  size: 200.0,
)
```

### Step 3: Poll / Verify Payment Status
Poll every **4–5 seconds** while the QR dialog is open (and also provide a manual **"Verify Payment"** button):

```http
GET /api/v1/taxi/delivery/rides/:rideId/payment-link/status
Authorization: Bearer <driver_token>
```

### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Payment verified",
  "data": {
    "paid": true,
    "status": "paid",
    "paymentLinkId": "plink_Q1abcXYZ123",
    "shortUrl": "https://rzp.io/i/AbCdEf12",
    "amount": 80,
    "currency": "INR",
    "order": {
      "_id": "...",
      "paymentMethod": "online",
      "paymentStatus": "paid",
      "amountToCollect": 0,
      "taxi": {
        "paymentMethod": "online",
        "collectedVia": "online"
      }
    }
  }
}
```

- When `data.paid == true`, stop polling, show **"Paid Online ✓"**, and allow the driver to complete the trip without collecting cash (`PATCH /complete` with `{}`).

---

## 4. Ride Job Payload Fields (`GET /rides/current` & Socket `ride:state`)

Every ride job returned by `/taxi/delivery/rides/current` and `/taxi/delivery/rides/:rideId` includes:

```json
{
  "paymentMethod": "cash",
  "paymentStatus": "pending",
  "amountToCollect": 80,
  "payment": {
    "method": "cash",
    "amountDue": 80,
    "paymentLink": {
      "id": "plink_Q1abcXYZ123",
      "shortUrl": "https://rzp.io/i/AbCdEf12",
      "status": "issued",
      "amount": 80
    }
  },
  "taxi": {
    "cashCollected": false,
    "collectedVia": "cash",
    "parcel": {
      "cashPayer": "sender"
    }
  }
}
```

### Driver UI Rules
1. If `paymentStatus == "paid"` or `paymentMethod == "online"`:
   - Show **"Paid Online — Nothing to collect"**.
2. Else if `taxi.cashCollected == true`:
   - Show **"Collected at Pickup (`taxi.collectedVia`) — Nothing to collect"**.
3. Else (`amountToCollect > 0`):
   - At **Pickup** (if `serviceType == "parcel"`): show optional **"Collect Payment Now"** (`Cash` / `My UPI` / `Razorpay QR`).
   - At **Drop**: require one of:
     - **Cash** → `complete` with `{ "collectedVia": "cash" }`
     - **Personal UPI** → `complete` with `{ "collectedVia": "upi" }`
     - **Razorpay QR / Link** → `POST /payment-link` → wait for `GET /payment-link/status` (`paid == true`) → `complete` with `{}`.

---

## 5. Partial COD Flow (Advance % Online Now + Remaining by Sender or Receiver)

When Admin enables **COD Advance** for Taxi/Parcel (e.g., 20% advance upfront, 80% remaining):

### 5.1 User App (Booking Time)
1. Call `GET /api/v1/taxi/deliveries/cod-option?amount=<fare>` (or read `cod` from quote/pricing).
2. Let the user choose:
   - **Payment Mode:** `Cash` (₹0 now) vs `COD` (`advanceAmount` now via Wallet/Razorpay, `remainingAmount` later).
   - **Remaining Payer (`parcel.cashPayer`):**
     - `"sender"` → Driver collects remaining amount at **Pickup**.
     - `"receiver"` → Driver collects remaining amount at **Drop**.
3. Send `parcel.cashPayer` inside `POST /api/v1/taxi/deliveries` (or `POST /api/v1/taxi/deliveries/cod-advance/order` + `/verify`).

### 5.2 Driver App (Pickup & Drop)
The ride job payload gives you:
- `taxi.fare`: Total fare (e.g., ₹100)
- `cod.advanceAmount`: Already paid upfront by user (e.g., ₹20)
- `amountToCollect` / `cod.remainingAmount`: Remaining due (e.g., ₹80)
- `taxi.parcel.cashPayer`: `"sender"` or `"receiver"`

**Driver UI behaviour:**
- **At Pickup (`REACHED_PICKUP`):**
  - Show breakdown: `Total ₹100 − Advance Paid ₹20 = Remaining Due ₹80`.
  - If `taxi.parcel.cashPayer == "sender"` and `!taxi.cashCollected` and `paymentStatus != "paid"`:
    - Show **Collect Remaining ₹80** with all 3 modes: **Cash**, **Personal UPI**, or **Razorpay QR/Link** (`POST /payment-link` with `payerRole: "sender"`).
  - If `taxi.parcel.cashPayer == "receiver"`:
    - Show info banner: *"Remaining ₹80 will be collected from Receiver at Drop."*
- **At Drop (`REACHED_DROP`):**
  - If already collected at pickup (`taxi.cashCollected == true`) or paid online (`paymentStatus == "paid"`):
    - Show *"Already settled — nothing to collect"* and allow immediate handover + `complete`.
  - Otherwise, show **Collect Remaining ₹80 from Receiver** with **Cash**, **Personal UPI**, or **Razorpay QR/Link** (`POST /payment-link` with `payerRole: "receiver"`).

### 5.3 Settlement & Cancellation
- **On Completion:** Platform keeps the ₹20 advance, and settles the remaining ₹80 based on how it was collected (`cash`/`upi` -> commission deducted from driver; `online` via Razorpay QR -> `fare - commission` credited to driver).
- **If Cancelled:** Paid advance (`cod.advanceAmount`) is refunded to the booking user's Buddy Wallet.
- **If Final Fare < Advance:** Excess advance is automatically refunded to the user's Buddy Wallet (`refundCodAdvanceExcess`).

---

## 6. User App (Booked Sender) — Optional In-App Online Payment

If the **booked user** (who has the app open) wants to pay the remaining COD amount directly from their own phone instead of scanning the driver's QR, the existing endpoints already handle `rideAmountDue` (fare minus any COD advance):

1. `POST /api/v1/taxi/rides/:rideId/fare-payment/razorpay/order` (`{ "useWallet": true | false }`)
2. Open Razorpay Checkout with `orderId` & `amount`
3. `POST /api/v1/taxi/rides/:rideId/fare-payment/razorpay/verify`

---

## 7. Multi-Pickup → Single Drop Parcel (Up to 3 Pickups)

Users can optionally add **up to 3 pickup locations (`A`, `B`, `C`)** going to **1 final drop (`Z`)**. Single-pickup bookings remain unchanged.

### 7.1 Quote & Booking (User App)

Pass `pickupStops` (array of 1 to 3 stops) in both Quote and Create Delivery:

```http
POST /api/v1/taxi/deliveries/quote
POST /api/v1/taxi/deliveries
```

```json
{
  "vehicleTypeId": "<VEHICLE_ID>",
  "pickup": [75.8577, 22.7196],
  "drop": [75.8937, 22.7533],
  "pickupAddress": "Pickup A address",
  "dropAddress": "Final Drop Z address",
  "paymentMethod": "Cash",
  "parcel": {
    "category": "Documents",
    "weight": "Under 5kg",
    "cashPayer": "sender",
    "senderName": "Rahul",
    "senderMobile": "9876543210",
    "receiverName": "Aman",
    "receiverMobile": "9123456789",
    "pickupStops": [
      {
        "stopIndex": 0,
        "address": "Pickup A address",
        "location": { "type": "Point", "coordinates": [75.8577, 22.7196] },
        "contactName": "Rahul",
        "contactMobile": "9876543210"
      },
      {
        "stopIndex": 1,
        "address": "Pickup B address",
        "location": { "type": "Point", "coordinates": [75.8700, 22.7300] }
      },
      {
        "stopIndex": 2,
        "address": "Pickup C address",
        "location": { "type": "Point", "coordinates": [75.8810, 22.7410] }
      }
    ]
  }
}
```
- **Distance & Pricing:** The server computes total road distance across all legs (`A → B → C → Z`) via Google Directions / OSRM and prices the trip on total road distance (no extra stop fee).
- **Per-Stop OTPs:** The server automatically generates a **unique 4-digit `otp`** for each stop in `parcel.pickupStops` and returns them to the booking user.

### 7.2 User Tracking Screen

Read `ride.parcel.pickupStops[]`:
- Each stop has `stopIndex`, `address`, `otp`, `status` (`"pending"` | `"arrived"` | `"picked_up"`), `otpVerifiedAt`, `pickupProof.url`.
- Show all pickup OTPs clearly to the user so they can share each stop's OTP with the driver when the driver reaches that stop.

### 7.3 Driver App (Flexible Stop Order)

The driver can visit any **pending** pickup stop in **any order** (e.g., nearest stop first):

In `GET /api/v1/taxi/delivery/rides/current` & `ride:state` socket payload:
- `taxi.isMultiPickup`: `true` when `pickupStops.length > 1`
- `taxi.pickupCount`: `3`, `taxi.pickedUpCount`: `0..3`
- `taxi.parcel.pickupStops[]`: includes `stopIndex`, `address`, `location`, `status`, `otpVerified` (raw `otp` is omitted on driver side), `pickupProof`.

#### Step A: Arrive at any pending Pickup Stop
```http
PATCH /api/v1/taxi/delivery/rides/:rideId/pickup-stops/:stopIndex/arrived
Authorization: Bearer <driver_token>
```

#### Step B: Upload Parcel Photo for that Pickup Stop
```http
POST /api/v1/taxi/delivery/rides/:rideId/parcel-proof
Authorization: Bearer <driver_token>
Content-Type: application/json

{
  "stage": "pickup",
  "stopIndex": 0,
  "imageUrl": "https://..."
}
```

#### Step C: Verify OTP for that Pickup Stop
```http
POST /api/v1/taxi/delivery/rides/:rideId/pickup-stops/:stopIndex/verify
Authorization: Bearer <driver_token>
Content-Type: application/json

{
  "otp": "4821"
}
```
- Requires that stop's `pickupProof` photo to be uploaded first.
- Marks that stop `status: "picked_up"`.
- Once **all** pickup stops are `picked_up`, the server automatically transitions the ride to `liveStatus: "started"` (`allPickupsCompleted: true`) so the driver can head to Final Drop (`Z`).

#### Step D: Payment Collection (Same Rules)
- If `cashPayer == "sender"`, the driver can collect **Cash / Personal UPI / Razorpay QR** at whichever pickup stop they visit first (`PATCH /cash-collected` or `POST /payment-link`). Once collected/paid, remaining stops & drop show *"Already collected / Paid online"*.
- If `cashPayer == "receiver"`, the driver collects at Final Drop (`Z`).
- At Final Drop (`Z`): upload `deliveryProof` (`stage: "delivery"`) and complete the trip (`PATCH /complete`).

