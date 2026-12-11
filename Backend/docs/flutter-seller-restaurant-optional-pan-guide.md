# Flutter Guide — Optional PAN Details in Seller & Restaurant Onboarding

Applies to **Seller (Quick Commerce)** and **Restaurant (Food)** Flutter Apps.

---

## 1. What Changed on Backend & Web
PAN details (**PAN Number**, **PAN Card Holder Name**, **PAN Image**) are now **completely optional** during both Seller and Restaurant onboarding:
- If the user leaves PAN fields empty, onboarding submission succeeds without any error.
- If the user **does** enter a PAN number, validate the standard Indian PAN format (`^[A-Z]{5}[0-9]{4}[A-Z]$`) before submitting.

---

## 2. Restaurant Onboarding (`Food`)

### Endpoints
- Save step 3 / Submit: `POST /api/v1/food/restaurant/onboarding/submit` (or `PATCH /api/v1/food/restaurant/onboarding/step/3`)

### PAN Fields (All Optional)
| Field | Type | Required? | Notes |
|---|---|---|---|
| `panNumber` | `String` | **Optional** | Send `""` or omit if empty. If provided, must match `^[A-Z]{5}[0-9]{4}[A-Z]$`. |
| `nameOnPan` | `String` | **Optional** | Send `""` or omit if empty. |
| `panImage` | `File / URL` | **Optional** | Omit file field if user didn't upload a PAN image. |

> **Still Required in Step 3:** `fssaiNumber`, `fssaiExpiry`, `fssaiImage`, `bank` details (`accountNumber`, `ifscCode`, `accountHolderName`, `accountType`), and `gstImage` (only when `gstRegistered == true`).

### Flutter Validation Example (Restaurant)
```dart
if (panNumber.trim().isNotEmpty &&
    !RegExp(r'^[A-Z]{5}[0-9]{4}[A-Z]$').hasMatch(panNumber.trim().toUpperCase())) {
  showError('Invalid PAN format (e.g. ABCDE1234F)');
  return;
}
// Do NOT block submission when panNumber, nameOnPan, or panImage are empty!
```

---

## 3. Seller Onboarding (`Quick Commerce`)

### Endpoint
- Save / Submit: `POST /api/v1/quick-commerce/seller/onboarding` (or `PATCH /api/v1/quick-commerce/seller/profile`)

### PAN Field (Optional)
| Field | Type | Required? | Notes |
|---|---|---|---|
| `panNumber` | `String` | **Optional** | Send `""` or omit if empty. If non-empty, validate `^[A-Z]{5}[0-9]{4}[A-Z]$`. |

### Flutter Validation Example (Seller)
```dart
if (panController.text.trim().isNotEmpty &&
    !RegExp(r'^[A-Z]{5}[0-9]{4}[A-Z]$').hasMatch(panController.text.trim().toUpperCase())) {
  showError('Invalid PAN format (e.g. ABCDE1234F)');
  return;
}
// Allow proceeding to next step / submitting without PAN number!
```

---

## 4. UI Checklist for Flutter
1. Update field labels to show **`(Optional)`** (remove `*` / required indicator) for:
   - `PAN number (Optional)`
   - `PAN Card Holder Name (Optional)`
   - `PAN image (Optional)`
2. Remove `!isEmpty` required checks on PAN fields in form validators and step-completion indicators.
3. Keep regex format validation **only when the field is non-empty**.
