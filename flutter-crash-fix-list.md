# Flutter: crash fix list (30 Dec 2026 tak ke reports)

Admin > Crash Reports me 291 reports the, 50 alag errors, aur unki asli wajah neeche ke 9 kaam hain. Upar wale sabse zaroori hain. Kaam 1 se 5 release app ke crash hain.

Line numbers us build ke hain jisme crash aaya, aapke code me thode aage-peeche ho sakte hain.

## 1. User app band ho jati hai: `error handler of Future.then must return a value` (77 baar, 32 users)

**Version:** 1.0.7, 1.0.8, 1.0.9. **Screen:** `/home`, `/login`.

**Wajah:** API fail hone par `catchError` / `onError` kuch return nahi karta, jabki Future ko value chahiye. Stack me app ki line nahi aati, isliye poore project me ye search karein: `.catchError(` aur `onError:`.

```dart
// Galat
api.getRefunds().catchError((_) {});
api.getRefunds().then((r) => r.items, onError: (e) { log(e); });

// Sahi
Future<List<Refund>> loadRefunds() async {
  try {
    return await api.getRefunds();
  } catch (e) {
    log('$e');
    return [];
  }
}
```

Result nahi chahiye to `unawaited(loadX())` likhein aur `try/catch` function ke andar rakhein.

**Kahan se shuru karein:** home screen khulte hi jo calls saath me jati hain. Zyadatar crash se theek pehle ye 3 calls fail hui thi, jo pehle backend par thi hi nahi: `/food/user/refunds`, `/food/user/cashback`, `/food/admin/cashback-settings/public`. Ab ye bana di hain (format sabse neeche), par `catchError` theek karna phir bhi zaroori hai. Internet jaane par yahi crash dobara aayega. Login screen ke crash me OTP wali calls dekhein (`request-otp`, `verify-otp`).

## 2. `Using "ref" when a widget is about to or has been unmounted` (39 baar) aur `No ProviderScope found` (13 baar)

**`dispose()` me `ref.read`:**

| File | Line |
|---|---|
| `presentation/quick/screens/quick_order_screen.dart` (`_TrackingMapState.dispose`) | 906 |
| `presentation/orders/screens/order_tracking_screen.dart` (`dispose`) | 82 |
| `presentation/taxi/screens/taxi_ride_screen.dart` (`dispose`) | 189 |

```dart
late final SocketService _socket;

@override
void initState() {
  super.initState();
  _socket = ref.read(socketProvider); // yahan save karein
}

@override
void dispose() {
  _socket.leave(id); // dispose me ref nahi
  super.dispose();
}
```

**`await`, timer ya stream ke baad `ref`:**

| File | Line | Kab |
|---|---|---|
| `presentation/quick/screens/quick_order_screen.dart` | 267, 280 | Timer / stream chalta reh gaya |
| `presentation/orders/screens/order_tracking_screen.dart` | 63, 112, 123 | App lifecycle aur listener |
| `presentation/address/widgets/address_picker_sheet.dart` | 169 | Default address save ke baad |
| `presentation/taxi/screens/taxi_ride_type_screen.dart` (`_book`) | 208 | Taxi advance pay hone ke baad |
| Driver app `features/profile/presentation/screens/profile_screen.dart` (`_load`) | 127 | Load ke baad |

- Har `await` ke baad `ref`, `setState` ya `context` se pehle: `if (!mounted) return;`
- `Timer`, `StreamSubscription` aur `AppLifecycleListener` ko `dispose()` me cancel karein.

> `taxi_ride_type_screen.dart:208` sabse pehle theek karein. Ye customer ke **paisa dene ke turant baad** crash hota hai.

## 3. `Overlay.of` null (15 baar, 11+ users)

**Screen:** `/home` (text field) aur toast dikhate waqt.

- `presentation/common_widgets/top_toast.dart:29`: `Overlay.of(context)` ki jagah root navigator ka overlay lein, aur null ho to toast chhod dein.

```dart
final overlay = rootNavigatorKey.currentState?.overlay;
if (overlay == null) return;
```

- `/home` par koi `TextField` Navigator ke **upar** bana hai (`MaterialApp.builder` me daala gaya popup, jaise "launching soon" ya naam wala). Use `showDialog` / `showModalBottomSheet` se kholein, ya apne `Overlay` me wrap karein.

## 4. Driver app band: `LocationServiceDisabledException` (11 baar)

**Screen:** `/main`, driver ke online hone par. GPS band ho to stream error deti hai aur use koi pakadta nahi.

```dart
if (!await Geolocator.isLocationServiceEnabled()) {
  // "GPS on karein" dialog, Geolocator.openLocationSettings()
  return;
}
_sub = Geolocator.getPositionStream(locationSettings: s).listen(
  _onPosition,
  onError: (Object e) => _showGpsOff(),
);
```

`Geolocator.getServiceStatusStream()` sunkar GPS wapas aane par stream dobara shuru karein.

## 5. Driver app start par band (11 baar)

| Error | Fix |
|---|---|
| `Failed to load font ... fonts.gstatic.com` (6) | Fonts app ke assets me daalein, aur `GoogleFonts.config.allowRuntimeFetching = false` |
| `[firebase_messaging/unknown] SERVICE_NOT_AVAILABLE` (5) | `getToken()` ko `try/catch` me rakhein, 5-10 second baad 3 baar retry karein. Token na mile to bhi app chalti rahe |

## 6. Restaurant app: `RenderBox was not laid out` (90 se zyada, sirf debug build, 1 phone)

**Screen:** `/orders`, `/payouts`. Asli error ye hai: `BoxConstraints forces an infinite width`. Koi 56 height wala button `Row` ke andar bina width ke hai. Use `Expanded` me rakhein, ya `minimumSize: Size.fromHeight(56)` hatakar `Size(0, 56)` karein. Baaki saare isi se paida hue hain.

## 7. `setState() or markNeedsBuild() called during build` (12 baar, debug)

User `/taxi` aur `/home`, driver `/driver-home`, seller `/order-history`. `build` ya `initState` me provider badla ja raha hai:

```dart
WidgetsBinding.instance.addPostFrameCallback((_) {
  if (mounted) ref.read(xProvider.notifier).load();
});
```

## 8. Screen se bahar content (8 baar, debug)

Driver app parcel photo / pickup screen par 35 pixel, user app `/home` par 48 pixel. `SingleChildScrollView` ya `Flexible` lagayein.

## 9. Ek-ek baar aaye

| File | Fix |
|---|---|
| `address/screens/add_address_screen.dart:375` | `animateCamera` se pehle `if (!mounted) return;` |
| `restaurant/screens/restaurant_screen.dart:260` | Bottom sheet ke builder me screen ka nahi, sheet ka `context` |
| Restaurant `LiveOrdersController.build` | `AppLifecycleListener.dispose()` do baar ho raha hai, ek hi baar karein |

---

## Backend me kya badla

**Nayi APIs** (login zaroori, `page` aur `limit` optional):

`GET /api/v1/food/user/refunds` ka `data`:

```json
{
  "totalRefunded": 150.5,
  "refunds": [
    { "id": "...", "orderId": "...", "orderDisplayId": "...", "restaurantName": "",
      "amount": 120.5, "status": "processed", "method": "wallet", "refundId": "...",
      "reason": "Refund for cancelled order #...", "creditedToWallet": true,
      "processedAt": "...", "orderStatus": "", "createdAt": "...", "updatedAt": "..." }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 2, "totalPages": 1 }
}
```

`GET /api/v1/food/user/cashback` ka `data`: `{ "totalEarned": 0, "items": [], "pagination": {...} }`

`GET /api/v1/food/admin/cashback-settings/public` (login nahi chahiye) ka `data`: `{ "cashbackSettings": { "isEnabled": false, ... } }`

Buddy me cashback scheme nahi hai. `isEnabled: false` ho to cashback section na dikhaiye.

**Driver push token:** `POST /api/v1/fcm-tokens/mobile/save` kai drivers ke liye 500 deta tha, ab save hota hai. Jis driver ka registration poora nahi hua, use **409** milta hai. Error na dikhayein, registration ke baad dobara save karein.

**QC delivery OTP:** bahut baar galat OTP par ab 500 ki jagah **429** aur sahi message aata hai. Message dikhaiye.

**Ab bhi backend par nahi hain, app se hata dein:** `/food/hero-banners/home-promotion/public` aur `/food/delivery/zones/current`.

## Test

1. Airplane mode me login screen aur home kholein: app band na ho.
2. Login ke baad home 10 baar kholein-band karein.
3. Order tracking, QC order aur taxi ride screen kholkar turant back dabayein.
4. Taxi advance pay karke turant screen badlein.
5. Driver app: GPS band karke online karein, phir chalti ride me GPS band karein.
6. Driver app bina internet ke start karein.
7. Release build se 1-2 din baad Admin > Crash Reports me naya version dekhein.
