# Flutter guide: distance-based delivery price + live ETA (Food and Marketplace)

Admin ab **Delivery & Platform Fee → Cart Delivery Speed** me "Distance-based delivery pricing and live ETA" card se slabs set karta hai.
Jab ye ON hota hai to server har cart par har mode (Standard / Priority / Saver) ka **price add-on** aur **distance wala ETA** bhejta hai.
Jab OFF hai to kuch nahi badalta (`speedQuotes` response me aata hi nahi) - purana flow chalta rahe.

## Kya badalna hai (customer app)

1. **ETA ke hardcoded strings hata do** ("30-45 mins", "15-25 mins", "45-60 mins") Cart -> Delivery Options cards se.
2. Har card ka ETA aur price server se lo (neeche). Address badalne par wahi pricing call dobara chalao jo delivery charge recalc karti hai - usi response me naya ETA bhi aa jata hai.
3. Card par price = `deliveryFeeBreakdown.baseFee + quote.feeModifier` (Food) - ye wahi hai jo bill me lagega. Delivery free (coupon/threshold) ho to `speedSkippedBecauseFreeDelivery == true`, price 0 dikhao.
4. Order place karte waqt purana payload hi bhejo: `deliverySpeedOptionId` (+ `deliveryOption` name). Server khud sahi fee aur ETA lagata hai (app ka bheja hua time/fee ignore hota hai).

## API

### Food - `POST /food/orders/calculate` (jo abhi cart pricing ke liye use ho raha hai)
Response `data.pricing.deliveryFeeBreakdown` me:

```json
{
  "distanceKm": 9.78,
  "baseFee": 106,
  "speedOptionId": "standard",
  "speedQuotes": [
    { "id": "saver",    "speedMode": "saver",    "feeModifier": 0,  "time": "50-60 mins", "estimatedTime": 51, "etaMinMinutes": 50, "etaMaxMinutes": 60 },
    { "id": "standard", "speedMode": "standard", "feeModifier": 0,  "time": "40-50 mins", "estimatedTime": 41, "etaMinMinutes": 40, "etaMaxMinutes": 50 },
    { "id": "priority", "speedMode": "priority", "feeModifier": 20, "time": "35-45 mins", "estimatedTime": 36, "etaMinMinutes": 35, "etaMaxMinutes": 45 }
  ]
}
```

### Marketplace - checkout preview (jo QC checkout abhi use karta hai)
Same `deliveryFeeBreakdown.speedQuotes` + `deliveryFeeBreakdown.baseFee` response me aata hai.

### Mapping rule
Har `quote.id` ko `GET .../delivery-speed-options` wali option `id` se match karo. Match mile to us option ka `feeModifier` aur `time` (aur `estimatedTime`) **quote wale values se replace** karo. Match na mile (option kisi mode se tied nahi) to option ki apni values hi dikhao.

```dart
final q = quotes.firstWhereOrNull((x) => x['id'] == option.id);
final modifier = q != null ? (q['feeModifier'] as num) : option.feeModifier;
final eta      = q != null ? q['time'] as String       : option.time;
final price    = freeDelivery ? 0 : max(0, baseFee + modifier);
```

## Rules jo server lagata hai (app me dobara calculate mat karo)

Base fee: by default (`baseFeeSource = rules`) wahi Distance Rules wala fee hai jo pehle se lagta hai (`deliveryFeeBreakdown.baseFee`). Card sirf Priority/Saver add-on aur ETA deta hai. Agar admin "slab fields" choose kare to neeche wali table se base fee banta hai. App dono me same code chalaye (`baseFee + feeModifier`).

Standard fee (sirf slab mode me, road km):

| Distance | Standard | Priority (+20) |
|---|---|---|
| 0 - 3 km | ₹40 | ₹60 |
| 3 - 7 km | ₹40 + (km-3) x ₹10 | +20 |
| 7 - 9.2 km | ₹100 flat | ₹120 |
| 9.2 km se zyada | ₹100 + (km-9.2) x ₹10 | +20 |

Saver = Standard + admin ka Saver offset (admin set karta hai, negative = discount).
Ye saari values admin badal sakta hai; app me kuch hardcode nahi karna.

Fraction of a km: admin choose karta hai - exact pro-rata (9.78 km = ₹106) ya every started km (9.78 km = ₹110).

ETA = restaurant prep + (km x travel min/km) + handover + mode offset; dikhta hai `min-(min+range) mins`
(example 9.78 km: Standard 40-50, Priority 35-45, Saver 50-60). Priority ETA hamesha Standard se kam.

## Test checklist (app me)

- 2 km wala address: Standard ₹40, Priority ₹60. 9.78 km wala address: ETA aur price **dono** badalte hain, card me purane fixed strings nahi.
- Address badalte hi ETA + price refresh hota hai (loader dikhao jab tak pricing response na aaye).
- Priority price Standard se exactly (admin ke add-on) zyada.
- Pricing OFF ho to cards purane jaise (admin ka typed ETA, purana fee modifier).
- Order place karne ke baad order screen/tracking par wahi ETA dikhe jo cart me dikha tha.
- Scheduled order me speed cards nahi dikhte (pehle jaisa).
