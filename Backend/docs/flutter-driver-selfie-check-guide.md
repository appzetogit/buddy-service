# Flutter Guide — Driver 3-Order Live Camera Selfie Verification

Applies to **Buddy Driver Flutter App** (`Food`, `Quick Commerce / Marketplace`, `Taxi Ride & Parcel`).

---

## 1. How the Flow Works
1. Every time a driver completes an order/trip across **Food**, **Quick Commerce**, or **Taxi**, the backend increments `selfieCheck.completedSinceLastSelfie`.
2. On the **3rd completed order**, the backend sets `selfieCheck.required = true` and:
   - Emits Socket.IO event **`driver:selfie_required`**
   - Sends FCM push notification (`data.type == "driver_selfie_required"`)
   - Blocks new available orders & order/ride accept (`HTTP 403` with `code: "SELFIE_REQUIRED"`) across **Food, QC, and Taxi** until a live camera selfie is uploaded.
3. Uploaded selfies are shown in **Food Admin → Deliveryman → Live Selfies (24h)** and **automatically deleted after 24 hours** (both MongoDB TTL & Cloudinary image cleanup).

---

## 2. API Endpoints

### A. Check Status
`GET /api/v1/food/delivery/selfie-check/status` *(or `GET /api/v1/driver/selfie-check/status`)*  
Headers: `Authorization: Bearer <driverAccessToken>`

Response:
```json
{
  "success": true,
  "data": {
    "required": true,
    "completedSinceLastSelfie": 3,
    "triggerEvery": 3,
    "requiredAt": "2026-12-11T12:30:00.000Z",
    "lastSelfieUrl": "",
    "lastSelfieAt": null,
    "lastService": "food"
  }
}
```
> Note: `GET /api/v1/food/delivery/orders/available` and `GET /api/v1/taxi/delivery/rides/available` also return `selfieRequired: true` and `orders: []` when blocked.

### B. Upload Live Camera Selfie
`POST /api/v1/food/delivery/selfie-check` *(or `POST /api/v1/driver/selfie-check`)*  
Headers: `Authorization: Bearer <driverAccessToken>`

- **Multipart (`multipart/form-data`):** field name `selfie` (or `image` / `photo`), optional `service` (`"food"` | `"quickCommerce"` | `"taxi"`).
- **OR JSON Base64:** `{ "imageBase64": "data:image/jpeg;base64,...", "service": "taxi" }`.

Response (`200 OK`):
```json
{
  "success": true,
  "message": "Live selfie uploaded and verified",
  "data": {
    "status": {
      "required": false,
      "completedSinceLastSelfie": 0,
      "triggerEvery": 3,
      "lastSelfieUrl": "https://res.cloudinary.com/...",
      "lastSelfieAt": "2026-12-11T12:31:00.000Z"
    }
  }
}
```

---

## 3. Flutter Camera Enforcement (`ImageSource.camera` Only!)
Never allow gallery (`ImageSource.gallery`) — always force the front camera:
```dart
final XFile? photo = await ImagePicker().pickImage(
  source: ImageSource.camera,
  preferredCameraDevice: CameraDevice.front,
  imageQuality: 80,
);
```

---

## 4. Socket.IO Events & Global Gate
- Listen to **`driver:selfie_required`** → immediately show a non-dismissible full-screen Camera Selfie Dialog.
- Listen to **`driver:selfie_verified`** → close the dialog and refresh available orders.
- Also check `GET /selfie-check/status` on app launch/resume, and if any accept endpoint returns `403` (`code == "SELFIE_REQUIRED"`), open the Camera Selfie Dialog.
