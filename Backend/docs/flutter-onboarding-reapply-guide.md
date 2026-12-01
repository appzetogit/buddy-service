# Flutter guide: onboarding reject -> edit -> re-apply (Seller, Driver, Restaurant)

Base URL: `https://sooperbuddy.in/api/v1`. All calls after login send `Authorization: Bearer <accessToken>`.

## 1. The idea (same for all three apps)
1. Partner finishes onboarding, admin **rejects** it (with a reason).
2. Partner logs in again with OTP. The app must **not** show a dead-end "rejected" screen. It shows the **reason** and an **Edit & Re-apply** button.
3. Onboarding opens again with every field **pre-filled** from the server. The partner fixes the problem and submits again.
4. Status goes back to **pending**; admin sees it again in the pending list (driver: tagged "Resubmitted", seller: "Re-applied").

Never ask the partner to create a new account. Never block the login of a rejected partner.

| | Seller (QC) | Driver (Food / QC / Taxi) | Restaurant |
|---|---|---|---|
| Login | `/seller/auth/*` | `/auth/*` (role `DRIVER`) | `/auth/restaurant/*` |
| Status source | `seller.approvalStatus` | `GET /driver/onboarding` | `GET /food/restaurant/onboarding` |
| Rejected value | `rejected` | `serviceStatuses[svc] = rejected` | `onboardingStatus = REJECTED` |
| Reason field | `approvalNotes` | `rejection[svc].reason` | `adminRemarks` / `rejectionReason` |
| Re-submit call | `PUT /seller/profile` + `submitForApproval=true` | `POST /driver/onboarding/complete` | `POST /food/restaurant/onboarding/submit` |

---

## 2. SELLER (Quick Commerce)

### Login
- `POST /seller/auth/request-otp` `{ "phone": "9876543210" }`
- `POST /seller/auth/verify-otp` `{ "phone": "...", "otp": "123456" }`
  -> `{ accessToken, refreshToken, seller: { _id, name, shopName, phone, email, approved, approvalStatus, onboardingSubmitted, approvalNotes } }`

### Decide the screen (after login / on app start)
```dart
final needsOnboarding = seller.approved == false &&
    (seller.onboardingSubmitted != true ||
     ['draft', 'rejected'].contains(seller.approvalStatus));
```
- `approvalStatus == 'rejected'` -> show a dialog/banner with `seller.approvalNotes` ("Your application needs changes"), button **Edit & Re-apply** -> onboarding.
- `approvalStatus == 'pending'` and `onboardingSubmitted == true` -> "Under review" screen (read only).
- `approved == true` -> home.

### Onboarding (4 steps, all pre-filled)
1. Business Profile  2. Store Details  3. Documents  4. Bank & UPI
- Pre-fill: `GET /seller/profile`.
- Save each step: `PUT /seller/profile` (JSON, or multipart when sending images).
- Final step: `PUT /seller/profile` with `submitForApproval=true` and the files `upiQrImage`, `shopLicenseImage`, `fssaiImage` (only re-send a file if the partner changed it).
- Response: status becomes `pending`, `onboardingSubmitted: true`, rejection cleared. **No onboarding fee is charged again** for a re-apply after rejection.
- Business categories: `GET/PUT /seller/business-categories` (see `flutter-business-categories-guide.md`).

### Admin side
Pending Sellers shows the seller as **Re-applied** (it still carries the old `approvalNotes`). Approving / rejecting again repeats the loop.

---

## 3. DRIVER (Food / Quick Commerce / Taxi share one account)

Use the **unified** flow only. The old `/food/delivery/auth` login returns `pendingApproval/isRejected` **without tokens**, so a rejected driver can never re-apply through it.

### Login
- `POST /auth/request-otp` / `POST /auth/verify-otp` with role `DRIVER`.
- A rejected driver who already finished onboarding still gets tokens (`needsOnboarding: false`, capabilities show the service as `rejected`).

### Read state (call on every app start and after login)
`GET /driver/onboarding` -> important fields:
```json
{
  "resubmitAllowed": true,
  "onboardingLocked": false,
  "rejectedServices": ["food"],
  "serviceStatuses": { "food": "rejected", "quickCommerce": "approved", "taxi": "pending" },
  "rejection": { "food": { "reason": "Licence photo blurry", "rejectedAt": "...", "partnerId": "..." } },
  "basics": {}, "kyc": {}, "bank": {}, "vehicle": {}, "foodVehicle": {}, "selfieUrl": "", "onboardingServices": []
}
```
- For each service in `rejectedServices`: show a card "**Food delivery - Rejected**", the `reason`, and **Edit & Re-apply**.
- If `resubmitAllowed == false` / `onboardingLocked == true`, hide the button (already pending/approved).

### Edit (only the steps of the rejected services)
Pre-fill every form from the `GET` response, then save changes with:
`PATCH /driver/onboarding/basics` · `/kyc` · `/bank` · `/vehicle` · `/vehicle-food` · `/vehicle-taxi` · `/services` · `/taxi-services` · `/selfie`

Recommended screens in re-apply mode: start at step 0, show **only** the steps needed by the rejected services (the web wizard does the same).

### Re-submit
`POST /driver/onboarding/complete`
-> `{ resubmitted: true, ... }`; the rejected services go back to `pending`, the reason is cleared, and a history entry (`resubmittedAt`, `previousStatus`, `previousRejectionReason`) is stored. Then show "Under review".

### Admin side
Join-requests list row has `isResubmission: true` (tag **Resubmitted**) and the modal shows the history of earlier rejections. Admin reject needs a **reason** (required), so `rejection[svc].reason` is always present.

---

## 4. RESTAURANT

### Login
- `POST /auth/restaurant/request-otp` / `POST /auth/restaurant/verify-otp`
- Rejected restaurant: response has tokens **and** `pendingApproval: true, isRejected: true, rejectionReason, rejectionStep (1-3), onboardingStatus: 'REJECTED'`.
- Submitted / under review: `pendingApproval: true, isRejected: false`, **no tokens** -> show "Under review".

### Read state
`GET /food/restaurant/onboarding` -> `onboarding { onboardingStatus, currentStep, completedSteps, adminRemarks, rejectionStep, ... }`
`onboardingStatus`: `NOT_STARTED | IN_PROGRESS | SUBMITTED | UNDER_REVIEW | APPROVED | REJECTED | BANNED`.

### Rejected screen
Show `adminRemarks` / `rejectionReason` and a button **Refill onboarding** -> open onboarding at `rejectionStep` (go back/next allowed to the other steps), all fields pre-filled.

### Edit steps
`PUT /food/restaurant/onboarding/step/:step` (multipart)
- 1 = profile, owner, location, zone, dietary (`profileImage`)
- 2 = cuisines, timings, estimatedDeliveryTime
- 3 = PAN, GST, FSSAI, bank (`panImage`, `gstImage`, `fssaiImage`) ; `menuImages` (max 10) on the step that uploads them.

### Re-submit
`POST /food/restaurant/onboarding/submit` - needs profile image, at least 1 menu image, PAN image and FSSAI image. Sets `SUBMITTED`, admin is notified.

### Important behaviours / gaps
- Saving **any** step of a REJECTED restaurant immediately flips `status` to `pending` and **clears the rejection reason**. So: show/keep the reason in the app **before** the first save (do not re-fetch it afterwards).
- Admin has no "Re-applied" tag or history for restaurants; it just reappears in Pending with reason "New Registration".

---

## 5. Common app rules
- Always route by server state on **app start**, not only after login (token may already be stored).
- Keep the rejection reason visible on the onboarding screen so the partner knows what to fix.
- Only re-upload images that changed.
- Handle `401` -> refresh token -> retry once; `403/423` locked -> show "Under review".
- Disable the submit button while the request is in flight (double submit).

## 6. QA checklist
- [ ] Admin rejects with a reason -> partner logs in -> reason is shown (all 3 apps)
- [ ] Edit & Re-apply opens onboarding pre-filled (text + existing images)
- [ ] Submit -> status pending, "Under review" screen, cannot edit meanwhile
- [ ] Admin: driver row tagged Resubmitted; seller shows Re-applied; restaurant back in Pending
- [ ] Reject again -> loop works a second time
- [ ] Seller: no onboarding fee asked on re-apply
- [ ] Driver with 2 services, only one rejected -> only that service's steps are asked, other service stays approved
- [ ] Kill and reopen the app on the rejected screen -> same screen restored
