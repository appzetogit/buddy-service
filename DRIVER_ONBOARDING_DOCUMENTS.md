# Driver onboarding documents: Driving Licence, PUC, Commercial Permit

| Document | Onboarding step | Required? | Saved at |
|---|---|---|---|
| Driving Licence (number + photo) | KYC | Yes (as before) | `kyc.drivingLicense` |
| PUC Certificate (photo) | Delivery vehicle | No | `foodVehicle.pucUrl` |
| Commercial Permit (photo) | Delivery vehicle | No | `foodVehicle.commercialPermitUrl` |

PUC and Commercial Permit are optional because many delivery bikes have no commercial permit.

## What changed

**Web driver onboarding (`/driver/onboarding`)**: the "Delivery" step has two new upload boxes, PUC Certificate and Commercial Permit.

**Backend**: `PATCH /api/v1/driver/onboarding/vehicle-food` now accepts `pucUrl` and `commercialPermitUrl`.
If a field is not sent, the saved value is kept. An empty string removes it. (Taxi vehicle already accepted both.)

**Admin panel**: the two documents are shown in the delivery partner join request details and in the delivery partner view.

## Check

1. New driver: upload both on the Delivery step, finish onboarding.
2. Admin: open the join request, both pictures are visible.
3. Skip both: onboarding still completes.

Drivers who finished onboarding earlier have no PUC / permit on record.
