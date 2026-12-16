# Flutter: crash reporting (User, Driver, Seller, Restaurant apps)

Every crash/unhandled error is sent to our backend and appears in **Admin > Food > Crash Reports**.
Reports are deleted after 30 days.

## API
`POST https://sooperbuddy.in/api/v1/crash-reports`

Header: `Authorization: Bearer <accessToken>` when logged in (the server then fills name and phone itself).
It also works without a token (crash on splash/login).

Body: one report, or `{ "reports": [ ... ] }` (max 20, for queued ones).

| field | notes |
|---|---|
| `app` | **required**: `user`, `driver`, `seller` or `restaurant` |
| `message` / `stack` | **at least one required** (max 2000 / 12000 chars) |
| `errorType` | e.g. `error.runtimeType.toString()` |
| `fatal` | `true` for uncaught errors |
| `screen` | current route name |
| `action` | what the user was doing, e.g. `place_order orderId=FOD-123` |
| `platform`, `osVersion`, `deviceModel` | from `device_info_plus` |
| `appVersion`, `buildNumber` | from `package_info_plus` |
| `network` | `wifi` / `mobile` / `none` |
| `occurredAt` | `DateTime.now().toUtc().toIso8601String()` |
| `userId`, `userName`, `userPhone` | optional, used only when no valid token (shown as "unverified") |

IP address is taken by the server; do not send it. Never put OTP, password, token or payment data in any field.

Responses: `201 {"success":true,"data":{"saved":1}}`, `400` bad body (drop it), `429` too many (keep, retry later). Limit: 30 requests per minute per IP.

## Code (`lib/crash_reporter.dart`)
Packages: `dio`, `shared_preferences`, `device_info_plus`, `package_info_plus`.

```dart
class CrashReporter {
  static const _url = 'https://sooperbuddy.in/api/v1/crash-reports';
  static const _key = 'pending_crashes';
  static const app = 'user'; // change per app
  static String screen = '';  // set from a NavigatorObserver
  static String action = '';  // set before risky steps
  static Map<String, dynamic> device = {}; // fill once at startup
  static Future<String?> Function()? token; // return your access token
  static bool _sending = false;

  static void init() {
    final old = FlutterError.onError;
    FlutterError.onError = (d) {
      old?.call(d);
      record(d.exception, d.stack, fatal: false);
    };
    PlatformDispatcher.instance.onError = (e, s) {
      record(e, s, fatal: true);
      return true;
    };
    flush(); // send what was saved before the app died
  }

  static Future<void> record(Object error, StackTrace? stack, {bool fatal = false}) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final list = prefs.getStringList(_key) ?? [];
      list.add(jsonEncode({
        ...device,
        'app': app,
        'errorType': error.runtimeType.toString(),
        'message': error.toString(),
        'stack': stack?.toString() ?? '',
        'fatal': fatal,
        'screen': screen,
        'action': action,
        'occurredAt': DateTime.now().toUtc().toIso8601String(),
      }));
      if (list.length > 20) list.removeRange(0, list.length - 20);
      await prefs.setStringList(_key, list); // save first, send second
      await flush();
    } catch (_) {} // the reporter must never crash the app
  }

  static Future<void> flush() async {
    if (_sending) return;
    _sending = true;
    try {
      final prefs = await SharedPreferences.getInstance();
      final list = prefs.getStringList(_key) ?? [];
      if (list.isEmpty) return;
      final t = await token?.call();
      final res = await Dio().post(_url,
          data: {'reports': list.map(jsonDecode).toList()},
          options: Options(
              headers: t == null ? null : {'Authorization': 'Bearer $t'},
              validateStatus: (s) => s == 201 || s == 400));
      if (res.statusCode == 201 || res.statusCode == 400) {
        final now = prefs.getStringList(_key) ?? [];
        await prefs.setStringList(_key, now.where((e) => !list.contains(e)).toList());
      }
    } catch (_) {
      // offline: stays queued
    } finally {
      _sending = false;
    }
  }
}
```

In `main()`:
```dart
WidgetsFlutterBinding.ensureInitialized();
CrashReporter.token = () async => await yourAuthStorage.accessToken();
CrashReporter.init();
runApp(const MyApp());
```

## Native crashes (recommended, optional)
Dart handlers cannot catch native Android/iOS crashes, ANRs or out-of-memory kills. For those add
`firebase_core` + `firebase_crashlytics` in each app. Those reports appear in the **Firebase console**,
not in our admin panel. If you add it, call both from the same handlers:
`FirebaseCrashlytics.instance.recordError(e, s, fatal: true);` and `CrashReporter.record(e, s, fatal: true);`.

## Test
Add a hidden button that runs `throw StateError('crash test');` and check Admin > Crash Reports.
