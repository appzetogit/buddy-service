# Flutter guide: Delivery speed cards (Saver / Standard / Priority) - price + live ETA

Food aur Marketplace (Quick Commerce) dono ke customer app ke liye. Backend + admin panel live hain.

## Flow ek line me
- **Base delivery fee** hamesha admin ke **Distance Rules** se aata hai (jaise abhi aata hai). Isme koi change nahi.
- Admin ne **Delivery Pricing** ON kiya ho to har speed card ke price me **mode ka add-on** judta hai (Priority +X, Saver -Y, Standard 0) aur har card ka **ETA distance se** nikalta hai.
- Admin ne OFF rakha ho (ya card par mode na laga ho) to card purane jaisa: admin ka typed ETA + Fee modifier. App ko dono case handle karne hain (neeche rule).
- "Auto apply by distance" OFF ho to customer teeno cards dekhkar choose karta hai (abhi live me OFF hai). ON ho to server sirf ek card bhejta/lagata hai - app purana behaviour hi rakhe.

## App me kya badalna hai
1. Cart -> Delivery Options cards se **hardcoded ETA strings hata do** ("30-45 mins", "15-25 mins", "45-60 mins").
2. Card ka **ETA aur price server ke response se** lo (neeche rule).
3. Customer **address badle** to wahi pricing API dobara bulao jo delivery charge recalc karti hai. Usi response me naya price + ETA aata hai. Jab tak response na aaye cards par loader dikhao.
4. Speed select karne par bhi wahi pricing API dobara chalao (selected `deliverySpeedOptionId` ke saath) - total bill server se aata hai.
5. Order place karte waqt purana payload hi bhejo (`deliverySpeedOptionId` + `deliveryOption` name). Server khud sahi fee aur ETA lagata hai, app ka bheja hua time/fee ignore hota hai.
6. Order ke baad tracking/order screen par wahi ETA dikhao jo order response me aaye (`deliveryTime`, `estimatedTime`) - ye ab distance wala hota hai.

## API

### Speed options ki list (card ka naam, badge, icon, description, info popup) - pehle jaisa
- Food: `GET /food/restaurant/delivery-speed-options`
- Marketplace: `GET /quick-commerce/delivery-options` (`speedOptions` array)

### Price + ETA (naya data pricing response me)
- Food: `POST /food/orders/calculate` -> `data.pricing.deliveryFeeBreakdown`
- Marketplace: `POST /quick-commerce/checkout/preview` (ya `/cart/preview`) -> `deliveryFeeBreakdown`

```json
{
  "distanceKm": 9.78,
  "baseFee": 120,
  "speedOptionId": "speed-2",
  "speedSkippedBecauseFreeDelivery": false,
  "speedQuotes": [
    { "id": "speed-1", "speedMode": "saver",    "feeModifier": -20, "time": "50-60 mins", "estimatedTime": 51, "etaMinMinutes": 50, "etaMaxMinutes": 60 },
    { "id": "speed-2", "speedMode": "standard", "feeModifier": 0,   "time": "40-50 mins", "estimatedTime": 41, "etaMinMinutes": 40, "etaMaxMinutes": 50 },
    { "id": "speed-3", "speedMode": "priority", "feeModifier": 20,  "time": "35-45 mins", "estimatedTime": 36, "etaMinMinutes": 35, "etaMaxMinutes": 45 }
  ]
}
```
`baseFee` = Distance Rules wala fee (is example me 7-10 km ke liye 120). `speedQuotes` tabhi aata hai jab admin ne Delivery Pricing ON kiya ho; warna key hi nahi hoti (ya null).

### Card banane ka rule
Har option (list API se) ke liye `speedQuotes` me us `id` ka quote dhoondo:

```dart
final q = quotes.firstWhereOrNull((x) => x['id'] == option.id);

final modifier = q != null ? (q['feeModifier'] as num) : option.feeModifier; // quote mile to uska, warna option ka
final eta      = q != null ? q['time'] as String       : option.time;
final price    = freeDelivery ? 0 : max(0, baseFee + modifier);
```
- `freeDelivery` = `speedSkippedBecauseFreeDelivery == true` ya `deliveryDiscount` se customer ka delivery fee 0 (coupon / free-delivery threshold). Tab price "FREE" dikhao (ETA phir bhi dikhao).
- Quote na mile (mode wala option nahi) -> option ki apni values. Kuch hardcode nahi.
- Selected card ka ETA = `estimatedTime` (minutes) agar number chahiye.

## Rules jo server lagata hai (app me dobara calculate mat karo)
- Price = Distance Rules fee + mode add-on (admin set karta hai). Priority hamesha Standard se add-on jitna zyada; Saver offset negative ho sakta hai.
- ETA = restaurant ka prep time (na ho to admin ka default) + (km x travel min/km) + handover + mode offset. Dikhta hai `min-(min+range) mins`. Example 9.78 km: Standard 40-50, Priority 35-45, Saver 50-60 (admin ke numbers ke hisaab se). Priority ETA hamesha Standard se kam.
- Free delivery coupon/threshold, multi-restaurant / split surcharge, peak hour, delivery GST: pehle jaise, server hi lagata hai.
- Scheduled order me speed cards nahi dikhte (pehle jaisa).
- Pickup (self pickup) me speed cards/fee nahi.

## Test checklist
- Paas wala address (<= 3 km) aur door wala (e.g. 9.78 km): dono me **price aur ETA dono badalne chahiye**, purane fixed strings kahin nahi.
- Address badalte hi cards refresh hon (loader ke saath).
- Priority price = Standard + admin ka add-on; Priority ETA < Standard ETA < Saver ETA.
- Cart me card ka price == bill ke delivery fee line me jo judta hai (selected card).
- Order place karne ke baad order screen ka ETA wahi jo cart me tha.
- Admin Delivery Pricing OFF karke dekho: cards purane jaise (admin ka typed ETA aur Fee modifier), app crash/blank nahi.
- Free delivery coupon lagao: price FREE, ETA dikhe.
