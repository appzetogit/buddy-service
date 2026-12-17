# Delivery app: Emergency / SOS help numbers (Flutter)

Admin sets these numbers in **Admin Panel → Delivery Emergency Help**. The delivery app must show them when the rider taps the Emergency / SOS button, and tapping a number must open the phone dialer. Backend is already live; no backend change needed.

## API
`GET /api/v1/food/delivery/emergency-help`
Header: `Authorization: Bearer <rider token>` (same as other delivery APIs).

Response:
```json
{
  "success": true,
  "message": "Emergency help fetched successfully",
  "data": {
    "medicalEmergency": "108",
    "accidentHelpline": "108",
    "contactPolice": "100",
    "insurance": "8888888888"
  }
}
```
A number the admin has not filled comes as an empty string `""`.

## What to build
1. On tapping the Emergency / SOS button, open a screen or bottom sheet and call the API above (fetch every time it opens, so admin changes show up without an app update; keep the last response to show if the network fails).
2. Show one row per number, in this order, with the label:
   - Medical Emergency -> `data.medicalEmergency`
   - Accident Helpline -> `data.accidentHelpline`
   - Contact Police -> `data.contactPolice`
   - Insurance -> `data.insurance`
   Each row shows the label, the number, and a call icon. **Hide rows whose number is empty.** If all are empty, show "Emergency numbers are not available right now".
3. Tapping a row opens the phone dialer with that number filled in (the rider presses the call button). Use `url_launcher`:

```dart
import 'package:url_launcher/url_launcher.dart';

Future<void> callNumber(String number) async {
  final cleaned = number.replaceAll(RegExp(r'[^0-9+]'), '');
  if (cleaned.isEmpty) return;
  final uri = Uri(scheme: 'tel', path: cleaned);
  if (!await launchUrl(uri)) {
    // show a snackbar: "Could not open the dialer"
  }
}
```

## Setup
- `pubspec.yaml`: add `url_launcher` (latest).
- Android 11+: add to `android/app/src/main/AndroidManifest.xml`, inside `<manifest>`:
```xml
<queries>
  <intent>
    <action android:name="android.intent.action.DIAL" />
    <data android:scheme="tel" />
  </intent>
</queries>
```
- iOS: add `tel` under `LSApplicationQueriesSchemes` in `Info.plist`.
- `launchUrl` with `tel:` opens the dialer only; no CALL_PHONE permission is needed.

## Quick test
1. In admin, set four different numbers and save.
2. Open the rider app -> Emergency / SOS: four rows appear with those numbers.
3. Clear one number in admin and save: that row disappears in the app.
4. Tap each row: the dialer opens with the right number.
