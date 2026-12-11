# Flutter Guide — Driver Login, Service Approvals & Onboarding Flow

Applies to **Buddy Driver Flutter App** (`Food`, `Quick Commerce / Marketplace`, `Taxi`).

---

## 1. Why a Driver Should NOT See Onboarding Again After Approval

When a driver logs in after completing onboarding (e.g. `Food` + `Quick Commerce` approved, `Taxi` = `not_enabled`), the Flutter app **must route based on `needsOnboarding` and `onboardingComplete`**, NOT by checking whether `taxi` is enabled.

### Primary Login Endpoint: `POST /api/v1/auth/verify-otp`
Request:
```json
{
  "phone": "7055585074",
  "otp": "123456",
  "role": "DRIVER"
}
```

Response (when onboarding is already completed):
```json
{
  "success": true,
  "data": {
    "accessToken": "...",
    "refreshToken": "...",
    "role": "DRIVER",
    "needsOnboarding": false,
    "services": ["food", "quickCommerce"],
    "capabilities": {
      "food": "approved",
      "quickCommerce": "approved",
      "taxi": "not_enabled"
    },
    "identity": {
      "id": "6b17d8fe70d9c725f8816db1",
      "identityId": "6b17d8fe70d9c725f8816db1",
      "phone": "7055585074",
      "name": "deepak",
      "onboardingComplete": true,
      "onboardingStep": "done",
      "onboardingServices": ["food", "quickCommerce"],
      "serviceStatuses": {
        "food": { "status": "approved" },
        "quickCommerce": { "status": "approved" },
        "taxi": { "status": "not_enabled" }
      },
      "activeService": "off"
    }
  }
}
```

> **Legacy endpoint (`POST /api/v1/auth/delivery/verify-otp`)** now also returns `needsOnboarding: false`, `onboardingComplete`, `onboardingServices`, `serviceStatuses`, `services`, and `capabilities`.

---

## 2. Exact Flutter Navigation Rules After OTP Verify

```dart
final data = response['data'];
final bool needsOnboarding = data['needsOnboarding'] == true;
final bool onboardingComplete = data['identity']?['onboardingComplete'] == true || data['onboardingComplete'] == true;

if (needsOnboarding || !onboardingComplete) {
  // Open Onboarding Wizard at data['onboardingStep']
  navigateToOnboarding(step: data['onboardingStep'] ?? 'services');
  return;
}

// Onboarding is complete — NEVER send back to Onboarding!
// Check per-service approval status:
final Map<String, dynamic> capabilities = Map<String, dynamic>.from(data['capabilities'] ?? {});
final bool hasAnyApproved = capabilities.values.any((s) => s == 'approved');

if (hasAnyApproved) {
  // Go straight to Driver Home / Dashboard; only enable tabs where capabilities[svc] == 'approved'
  navigateToDriverHome(capabilities: capabilities);
} else {
  // All selected services are still pending or rejected -> show Verification Pending / Resubmit screen
  navigateToPendingVerification(serviceStatuses: data['identity']?['serviceStatuses']);
}
```

---

## 3. Refreshing State Inside the App (`GET /api/v1/driver/onboarding/state`)

Call `GET /api/v1/driver/onboarding/state` (with `Authorization: Bearer <accessToken>`) on app resume or pull-to-refresh to get live approval updates:
- `onboardingComplete`: `true` once submitted
- `onboardingLocked`: `true` unless any selected service is `rejected`
- `resubmitAllowed`: `true` only when a service has `status == "rejected"`
- `serviceStatuses`: `{ food: { status }, quickCommerce: { status }, taxi: { status } }`
- `capabilities`: `{ food, quickCommerce, taxi }` (`"approved" | "pending" | "rejected" | "not_enabled"`)

---

## 4. Important Rules for Multi-Service Drivers
1. **Never treat `taxi: "not_enabled"` as incomplete onboarding** — a driver who only applied for `food` + `quickCommerce` will always have `taxi: "not_enabled"`.
2. **Only show/enable service toggles** for services where `capabilities[service] == "approved"`.
3. **If a service is `"pending"`**, show a `"Pending Admin Approval"` badge on that specific service card instead of reopening the whole onboarding wizard.
4. **If `onboardingComplete == true` and no service is `"rejected"`**, `resubmitAllowed` is `false` — do not send the driver to onboarding forms.
