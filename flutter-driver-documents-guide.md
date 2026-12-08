# Driver app (Flutter): Driving Licence, PUC and Commercial Permit at onboarding

Base URL: `https://sooperbuddy.in/api/v1`. All onboarding calls need the driver's `Authorization: Bearer <token>`.

| Document | Screen | Required? |
|---|---|---|
| Driving Licence (number + photo) | KYC | Yes |
| PUC Certificate (photo) | Vehicle | No |
| Commercial Permit (photo) | Vehicle | No |

## 1. Upload the photo

`POST /uploads/image` (multipart): `file`, `folder = driver/onboarding`. Use jpg / png / webp, up to 5 MB.
Take the link from `data.url`.

```dart
Future<String> uploadDoc(Dio dio, String path) async {
  final res = await dio.post('/uploads/image', data: FormData.fromMap({
    'file': await MultipartFile.fromFile(path),
    'folder': 'driver/onboarding',
  }));
  return res.data['data']['url'] as String;
}
```

## 2. Save the vehicle with PUC and permit

Food delivery vehicle: `PATCH /driver/onboarding/vehicle-food`

```json
{
  "type": "bike",
  "number": "MP09AB1234",
  "make": "Honda",
  "model": "Shine",
  "pucUrl": "https://sooperbuddy.in/uploads/...",
  "commercialPermitUrl": "https://sooperbuddy.in/uploads/..."
}
```

Taxi vehicle: `PATCH /driver/onboarding/vehicle-taxi` takes the same two fields, next to the fields you already send.

- Leave a field out to keep the saved photo (food vehicle). Send `""` to remove it.
- For taxi, send both links every time you save the vehicle; a missing field clears it.

## 3. Driving Licence (already required, no change)

`PATCH /driver/onboarding/kyc`

```json
{
  "aadhaar": { "number": "123412341234", "documentUrl": "https://..." },
  "drivingLicense": { "number": "MP09 20230012345", "documentUrl": "https://..." }
}
```

## 4. Showing saved values

`GET /driver/onboarding` returns `data.foodVehicle.pucUrl`, `data.foodVehicle.commercialPermitUrl` and
`data.kyc.drivingLicense`. Pre-fill the upload boxes from these (for example after a rejected application).

## UI

- Vehicle screen: two upload cards, "PUC Certificate (optional)" and "Commercial Permit (optional)", with camera and gallery, preview and remove.
- Do not block "Next" when they are empty. Block it while a photo is still uploading.
