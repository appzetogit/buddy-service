# Flutter (customer app): ek-ek service par "Coming Soon"

Customer poori app normal chalata hai. Home par Food, Marketplace, Taxi aur Parcel (Porter) ke tab / card dikhte hain. Admin jis service ko "Coming soon" kare, **sirf us tab par tap karne par** Coming Soon screen khulti hai. Baaki services chalti rehti hain.

Admin page: Food admin → Customer management → **Service Coming Soon**.

Sirf customer app ke liye hai. Driver, seller aur restaurant app mein kuch nahi karna.

Purana "Launching Soon" (poori app band karne wala, `flutter-launching-soon-guide.md`) **waisa hi hai, usme kuch na badlein**. Pehle wo check hota hai, `blocked: false` ho to ye wala.

## API

`GET /api/v1/service-launch` (login ki zaroorat nahi)

```json
{
  "success": true,
  "data": {
    "services": {
      "food": { "comingSoon": false },
      "quick_commerce": { "comingSoon": false },
      "taxi": {
        "comingSoon": true,
        "title": "Taxi is coming soon",
        "message": "We're getting this ready for you. It will be live very soon!",
        "launchDate": "2027-02-01"
      },
      "parcel": { "comingSoon": false }
    }
  }
}
```

| Field | Matlab |
|---|---|
| `services.<key>.comingSoon` | `true` = is service par Coming Soon screen |
| `title`, `message` | Admin ka likha text. App mein apna text fix na karein |
| `launchDate` | `YYYY-MM-DD` ya `null`. `null` ho ya date nikal chuki ho to date wala hissa na dikhayein |

Keys wahi hain jo home screen ke service card (`/common/home-config`) ke `linkValue` mein aati hain: `food`, `quick_commerce`, `taxi`, `parcel`.

Date aane par service **apne aap nahi khulti**, admin "Open" dabata hai. App date dekh kar khud faisla na kare.

## Kab bulana hai

1. App start, aur background se wapas aane par.
2. App khuli ho to har 60 second.
3. Call fail ho ya `services` na aaye to **sab services open** maanein.

Jawab ek global state (Provider / Bloc / GetX) mein rakhein, taaki har tab wahi dekhe.

## Tap par kya karna hai

```dart
void openService(BuildContext context, String key) {
  final info = launchState.services[key];
  if (info?.comingSoon == true) {
    Navigator.push(context, MaterialPageRoute(
      builder: (_) => ServiceComingSoonPage(serviceKey: key),
    ));
    return;
  }
  openServiceHome(key); // jaisa abhi hota hai
}
```

Ye check **har raste** par lagayein, sirf home tab par nahi:

- Home ke tab, service cards aur bottom bar
- Hero banner (`linkType` service ho), search result, push notification aur deep link
- Taxi ke andar ka Parcel card: key `parcel`
- Outstation, rental, airport: key `taxi`

Tab / card par chhota "Soon" badge dikhayein. **Tab ko chhupayein ya disable na karein**, tap par screen khulni chahiye.

Customer service ke andar ho aur 60 second wali call mein wo `comingSoon` ho jaye:

- Home, list, cart, location ya vehicle chunne wali screen par ho to Coming Soon screen dikhayein.
- **Chal rahe order / ride ki tracking, payment, My Orders, Profile, Wallet aur Support kabhi na rokein.**

## Coming Soon screen

Poori screen, back button ke saath. Upar se neeche:

1. Background diagonal gradient `#059669` → `#16A34A` → `#0F766E`, text safed, kono mein do halke blur gole.
2. 112 dp ka gola (safed, 15% opacity), andar us service ki picture (app mein jo tab ki image hai, 80 dp). Parcel ke liye box icon.
3. Chhota label: service ka naam (jaise "Taxi").
4. `title` (36 sp, bold), phir `message` (16 sp).
5. `launchDate` ho to box: "Coming soon on", "1 February", "30 days to go". Aaj ho to "Launching today!", 1 din ho to "1 day to go".
6. **"Open now"**: jo services open hain unke button (picture + naam). Tap par wo service khule. Koi open na ho to ye hissa na dikhayein.
7. Do outline button: **My orders** (usi service ke) aur **Profile**.

Screen scroll honi chahiye, chhote phone par content kat na jaye. Screen khuli ho aur admin service open kar de, to agli call par screen apne aap band karke service khol dein.

```dart
class ServiceLaunch {
  final bool comingSoon;
  final String title, message;
  final DateTime? launchDate;
  ServiceLaunch.fromJson(Map<String, dynamic> j)
      : comingSoon = j['comingSoon'] == true,
        title = j['title'] ?? '',
        message = j['message'] ?? '',
        launchDate = j['launchDate'] == null ? null : DateTime.tryParse(j['launchDate']);
}
```

## Order API ka naya error

Band service ka **naya** order server bhi rokta hai (purani app version ke liye):

| API | Service |
|---|---|
| `POST /api/v1/food/orders` | `food` |
| `POST /api/v1/quick-commerce/orders` | `quick_commerce` |
| `POST /api/v1/taxi/rides` | `taxi` (`serviceType: "parcel"` ho to `parcel`) |
| `POST /api/v1/taxi/deliveries` | `parcel` |

Jawab HTTP **403**:

```json
{ "success": false, "message": "Taxi is coming soon. We're getting this ready for you...", "code": "SERVICE_COMING_SOON" }
```

`code` `SERVICE_COMING_SOON` ho to `service-launch` dobara bulayein aur Coming Soon screen dikhayein. Sirf 403 dekh kar logout **na** karein.

Pehle se bane order ka payment verify, cancel, tracking aur rating pehle ki tarah chalte hain.

## Test checklist

1. Admin Taxi ko "Coming soon" kare: 1 minute mein Taxi tab par "Soon" badge, tap par screen. Food aur Marketplace normal.
2. Parcel card Taxi ke andar se aur home se, dono jagah se sahi screen khole.
3. Title, message aur date admin badle: app mein wahi dikhe.
4. "Open now" se Food khule.
5. Chal rahi ride ke dauran Taxi band ho: tracking chalti rahe.
6. Banner, notification aur deep link se bhi screen aaye.
7. Admin "Open" kare: 1 minute mein service khul jaye, app band kiye bina.
8. Internet band ho: app na ruke.
