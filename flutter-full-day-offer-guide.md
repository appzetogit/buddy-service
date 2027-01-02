# Flutter (driver app): Full Day Offer (12 ghante = ₹400 extra)

Driver ek din mein poore 12 ghante ke gig slot book kare aur utna time app chalu rakh kar kaam kare, to use order ki kamai ke **upar se** ₹400 milte hain. Amount, ghante, chhoot, reject limit, zone, aur popup ka message aur rules admin set karta hai. **App mein 400 ya 12 kahin bhi fix (hard-code) na karein**, sab API se aata hai.

## Flow

1. App khulte hi driver ko offer ka **popup** dikhta hai. "Book slots" se wo Gigs page par jata hai aur kal ya aage ke din ke slot book karta hai (booking API pehle wali hi hai).
2. Us din pehla slot shuru hote hi server timer shuru kar deta hai. App ko "start" nahi bhejna.
3. Ek minute tabhi judta hai jab **chaaron** baatein sahi hon: booked slot chal raha ho, driver Online ho, pichle 5 minute mein GPS aaya ho, aur driver offer wale apne zone ke andar ho.
4. Poore ghante hote hi status `completed`. Driver aur admin dono ko push jata hai.
5. Admin "Add to wallet" dabata hai, tab status `paid` aur paisa wallet mein. **App se claim karne ka koi button nahi hai.**

Timer server par chalta hai. App sirf dikhati hai, isliye phone ka time badalne se kuch nahi hota.

## API 1: offer aur timer

`GET /api/v1/gigs/rider/offer` (`Authorization: Bearer <driver token>`)

```json
{
  "success": true,
  "message": "OK",
  "data": {
    "serverTime": "2027-01-05T05:11:20.000Z",
    "offer": {
      "amount": 400,
      "requiredMinutes": 720,
      "graceMinutes": 30,
      "maxRejects": 1,
      "services": ["food", "quickCommerce", "taxi"],
      "popup": {
        "key": "1799999999000",
        "title": "Full Day Offer",
        "message": "Poore din gig slot book karke kaam karein...",
        "rules": ["Duty ke dauran GPS ON rakhein aur app chalu rakhein.", "Apne zone ke andar rahein."]
      }
    },
    "today": {
      "date": "2027-01-05",
      "status": "running",
      "amount": 400,
      "requiredMinutes": 720,
      "graceMinutes": 30,
      "workedMinutes": 221,
      "remainingMinutes": 499,
      "isCounting": true,
      "pauseReason": "",
      "failReason": "",
      "rejectedCount": 0,
      "maxRejects": 1,
      "slots": [{ "startAt": "2027-01-05T01:30:00.000Z", "endAt": "2027-01-05T02:30:00.000Z" }],
      "endsAt": "2027-01-05T17:30:00.000Z",
      "completedAt": null,
      "paidAt": null
    },
    "upcoming": [
      { "date": "2027-01-06", "bookedMinutes": 660, "qualifies": false, "startsAt": "2027-01-06T02:30:00.000Z" }
    ],
    "history": []
  }
}
```

| Field | Matlab |
|---|---|
| `offer` | `null` = is driver ke zone mein offer band hai |
| `offer.services` | Driver ke jin services ke zone offer mein hain. Sirf inhi services wale slot 12 ghante mein ginte hain |
| `offer.popup` | Admin ka likha title, message aur rules |
| `today` | `null` = aaj ka timer shuru nahi hua, ya aaj ke slot kam hain |
| `upcoming` | Aage ke din. `qualifies: false` ho to `requiredMinutes - bookedMinutes` itna aur book karna hai |
| `history` | Pichle din, `today` jaise hi fields |
| `maxRejects` | `null` = reject ki koi limit nahi |

`offer` aur `today` **dono** `null` hon to card mat dikhayein. `offer` `null` ho par `today` ho, to card dikhayein: admin ne offer band kiya hai par driver ka aaj ka din purani shart par chalta rahega.

### `status`

| status | Driver ko kya dikhayein |
|---|---|
| `running` | Timer. `isCounting` true = chal raha hai, false = ruka hua, `pauseReason` dikhayein |
| `completed` | "12 ghante poore! ₹400 admin ke approve karne par milenge" |
| `paid` | "₹400 wallet mein aa gaye" |
| `failed` | `failReason`: `hours` = ghante poore nahi hue, `rejects` = zyada order reject kiye |

### `pauseReason`

| Value | Message |
|---|---|
| `offline` | Aap offline hain. Online ho jaiye |
| `no_gps` | GPS ON karein aur app chalu rakhein |
| `outside_zone` | Aap apne zone se bahar hain |
| `no_slot` | Abhi koi booked slot nahi hai |
| khaali, par `isCounting` false | Timer shuru ho raha hai |

## Popup (naya)

App khulne par API 1 bulayein aur popup tab dikhayein jab **teeno** sahi hon:

1. `offer` `null` nahi hai.
2. `today` `null` hai (shift shuru ho gayi ho to popup nahi, Gigs page ka timer dikhega).
3. Ye popup aaj pehle nahi dikhaya. Phone mein `"<popup.key>:<aaj ki date>"` save karein aur usi se milayein.

Isse popup **din mein ek baar** aata hai, aur admin offer badle to `key` badal jati hai, isliye turant dobara aata hai.

Popup mein upar se neeche:

- `popup.title`
- Bada hara box: "₹{amount} extra" aur "{requiredMinutes / 60} hours in one day". Ye number **message se nahi, in fields se** lein.
- `popup.message` (khaali ho to na dikhayein; line break waise hi rakhein)
- `popup.rules` number wali list mein, aur `maxRejects` `null` na ho to aakhri line: "Rejects allowed in a day: {maxRejects}"
- Do button: **Close** aur **Book slots** (Gigs page)

List lambi ho sakti hai (20 rule tak), isliye beech ka hissa scroll ho aur button hamesha dikhein. Koi order chal raha ho ya naya order aa raha ho to popup **na** dikhayein. Yahi details Gigs page ke card mein "Offer details and rules" ke andar bhi rakhein, taaki driver baad mein padh sake.

```dart
final d = res.data;
if (d.offer != null && d.today == null && activeOrder == null && incomingOrder == null) {
  final seen = '${d.offer!.popup.key}:${DateFormat('yyyy-MM-dd').format(DateTime.now())}';
  if (prefs.getString('gig_offer_popup_seen') != seen) {
    await showGigOfferPopup(d.offer!);
    await prefs.setString('gig_offer_popup_seen', seen);
  }
}
```

## Timer dikhana

Server minute mein ginta hai, app beech ke second khud chalaye:

```dart
int shownSeconds(OfferDay d, DateTime loadedAt) {
  final base = d.workedMinutes * 60;
  if (!d.isCounting) return base;
  final extra = DateTime.now().difference(loadedAt).inSeconds.clamp(0, 59);
  return min(base + extra, d.requiredMinutes * 60);
}
```

- Har 1 second screen update karein, har **30 second** API dobara bulayein.
- App background se wapas aaye (`AppLifecycleState.resumed`) to turant API bulayein.
- Apna alag total phone mein save na karein. Har baar server ka `workedMinutes` hi sahi hai.

## API 2: GPS bhejna (sabse zaroori)

`PATCH /api/v1/food/delivery/availability`

```json
{ "status": "online", "latitude": 29.2104, "longitude": 78.9619 }
```

- Online rehte hue **har 60 second** bhejein, **driver khada ho tab bhi**. Sirf hilne par GPS bhejenge to khade driver ka timer 5 minute baad ruk jayega.
- App minimize ya screen band ho tab bhi chalna chahiye. Android par foreground service (notification ke saath) aur "Allow all the time" location, battery optimization se chhoot. iOS par background mode `location`.
- `latitude` / `longitude` number bhejein, string nahi. String par location save nahi hoti.
- Driver khud Offline kare tabhi `"status": "offline"` bhejein. App band hone par apne aap na bhejein.

## API 3: order reject

Driver "Reject" dabaye to ye API zaroor bulayein, warna admin ki reject limit nahi chalegi:

| Service | API |
|---|---|
| Food | `PATCH /api/v1/food/delivery/orders/:orderId/reject` |
| Marketplace | `PATCH /api/v1/quick-commerce/delivery/orders/:orderId/reject` |
| Taxi | `PATCH /api/v1/taxi/delivery/rides/:rideId/reject` |

- Ek hi order dobara reject ho to ek hi baar ginta hai.
- Limit se ek zyada reject hote hi `status` `failed` ho jata hai. Isliye reject se pehle poochein, jab `today.status == "running"` aur `rejectedCount >= maxRejects` ho: "Ye order reject kiya to aaj ka ₹400 offer khatam ho jayega. Reject karein?"
- Order popup ka time khatam hone par (driver ne kuch nahi dabaya) app abhi jo karti hai **wahi rakhein, kuch na badlein**. Taxi mein app tab bhi ye API bulati hai taaki ride agle driver ko jaye, aur wo bhi reject mein ginta hai.

## Push notification

`data.type` = `gig_offer`. Tap par Gigs page kholein aur API 1 bulayein.

| `data.status` | Baaki data |
|---|---|
| `completed` | `date`, `amount` |
| `failed` | `date`, `reason` (`hours` / `rejects`) |
| `paid` | `date`, `amount` |

Paisa aane par wallet ki bonus history mein "Full day gig offer: 12 hours on 2027-01-05" likha aata hai.

## Test checklist

1. Offer wale zone ka driver popup aur card dekhe, doosre zone ka nahi. Popup band karke app dobara kholein: usi din phir na aaye. Admin Save kare to phir aaye.
2. 11 ghante book karne par "1 ghanta aur book karein" dikhe, 12 par "aap offer mein hain".
3. Slot shuru hone ke 1 minute mein timer chale.
4. Screen band karke 15 minute rakhein: timer chalta rahe.
5. GPS band karein: lagbhag 5 minute mein timer ruke aur sahi message aaye.
6. Offline karein: 1 minute mein ruke. Online par phir chale.
7. Zone se bahar ki location par `outside_zone` dikhe.
8. Limit se zyada reject par offer khatam dikhe.
9. Admin paisa de to push aaye aur wallet badhe.

Jaldi test karne ke liye admin "Hours in a day" 1 kar sakta hai. Slot phir bhi ek din pehle book karna hoga.
