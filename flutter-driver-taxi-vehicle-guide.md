# Driver app: separate Delivery and Taxi vehicles in onboarding

## The problem
When a driver selects **Taxi**, the app shows only Bike / Scooter. That is the Delivery list.
Taxi needs its own screen with its own list, so a driver can deliver food on a bike and take car rides in a car.

The backend already stores the two vehicles separately (`foodVehicle`, `taxiVehicle`).

## Flow

| Selected services | Vehicle screens |
|---|---|
| Food | Delivery vehicle |
| Taxi | Taxi vehicle |
| Food + Taxi | Delivery vehicle, then Taxi vehicle |
| Food + Quick Commerce + Taxi | Delivery vehicle (once, shared by Food and QC), then Taxi vehicle |
| Quick Commerce only | No vehicle screen (current backend behaviour) |

Order: Services → Delivery vehicle → Taxi vehicle → About you → KYC → Bank → Selfie → Submit.

Do not build the order on the phone. After every save, go to the `onboardingStep` returned by the server:
`services`, `vehicle_food`, `vehicle_taxi`, `basics`, `kyc`, `bank`, `selfie`, `done`.

Base URL: `/api/v1/driver/onboarding`, with the driver token.
Every response is `{ "success": true, "message": "...", "data": { ... } }`. On an error, show `message`.

## 1. Services
`PATCH /services`
```json
{ "services": ["food", "quickCommerce", "taxi"] }
```

## 2. Delivery vehicle (Food)
Title: **Delivery vehicle**. Options: **Bike, Scooter** only.

`PATCH /vehicle-food`
```json
{ "type": "bike", "number": "MH12AB1234", "make": "Honda", "model": "Activa" }
```

## 3. Taxi vehicle
Title: **Taxi vehicle**. This is a new screen. Do not reuse the Bike / Scooter list.

### 3a. Load the list
`GET /taxi-vehicle-types`
```json
{
  "vehicleTypes": [
    {
      "id": "665f1c2a9b1e4a0012345678",
      "name": "Sedan",
      "description": "4 seater",
      "transportType": "taxi",
      "iconType": "car",
      "capacity": 4,
      "image": "https://..."
    }
  ]
}
```
- Show every item as a card: image, name, description. The list is managed by admin, so do not hardcode it.
- `image` can be an empty string: show a placeholder.
- Empty list: show "No vehicle types available" with a retry button.

### 3b. Ride types
Checkboxes: **City** (`city`), **Outstation** (`outstation`), **Parcel** (`parcel`). At least one. Tick all by default.

### 3c. Save
`PATCH /vehicle-taxi`
```json
{
  "vehicleTypeId": "665f1c2a9b1e4a0012345678",
  "number": "MH14CD5678",
  "make": "Maruti",
  "model": "Dzire",
  "color": "White",
  "serviceCategories": ["city", "outstation", "parcel"]
}
```
Always send `vehicleTypeId`. It decides which bookings the driver receives.

| Field | Rule |
|---|---|
| `vehicleTypeId` | the `id` of the selected card |
| `number` | required, like `MH12AB1234`, no spaces |
| `make`, `model` | required, 2 to 60 characters |
| `color` | optional |
| `photoUrl`, `rcUrl`, `insuranceUrl`, `commercialPermitUrl`, `pucUrl` | optional `http(s)` URLs |

The taxi vehicle can be a different vehicle with a different number from the delivery vehicle.
A number already registered to another driver is rejected.

One driver has **one** taxi vehicle. Saving again replaces it.

## 4. Resume, submit, later changes
- `GET /` returns `onboardingStep`, `onboardingServices`, `taxiServiceCategories` and `foodVehicle`. Open the screen for `onboardingStep`.
- It does **not** return the saved taxi vehicle yet, so the taxi form cannot be pre-filled from the server. Ask backend if you need it.
- `POST /complete` fails with "Add your taxi vehicle details" if Taxi is selected and step 3 was skipped.
- Change ride types later: `PATCH /taxi-services` with `{ "serviceCategories": ["city"] }`.

## Which bookings the driver gets
| Delivery vehicle | Taxi vehicle | Car ride | Bike ride | Truck parcel |
|---|---|---|---|---|
| Bike | Bike | no | yes | no |
| Bike | Car | yes | yes | no |
| Bike | Truck | no | yes | yes |

## Test
1. Food + Taxi: both vehicle screens appear, Delivery first.
2. Taxi screen shows the admin list (car, auto, truck...), not just Bike / Scooter.
3. Select a car, finish, get approved, turn Taxi on and go online: a car booking reaches the driver.
4. Taxi only: only the taxi vehicle screen appears.
5. Close the app on the taxi screen and reopen: it resumes on the taxi screen.
