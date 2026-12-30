# Flutter (user app, driver app): Taxi online payment

Base URL: `https://sooperbuddy.in/api/v1/taxi`. Har call me `Authorization: Bearer <token>`.

Ye ride, parcel aur outstation, teeno par lagta hai. Outstation me booking par 25% advance bhi lagta hai, uska flow [Outstation](#outstation) section me hai.

## Niyam

**Online ride payment ke bina complete nahi hogi.** Driver complete dabaye aur payment na hua ho, to server **409** dega aur ride khuli rahegi.

Payment in 4 me se kisi ek tareeke se ho sakta hai:

| Tareeka | Kaun karta hai | Driver wallet (₹100 ki ride, 10% commission) |
|---|---|---|
| Online (Razorpay) | Customer, user app se | +₹90 |
| Buddy Wallet | Customer, user app se | +₹90 |
| Company QR / link | Driver dikhata hai, customer scan karta hai | +₹90 |
| Cash | Driver "Cash received" dabata hai | -₹10 (₹100 cash driver ke paas) |

Cash ride me kuch nahi badla.

## Flow

1. Customer "Online" chunkar ride book karta hai. Abhi kuch nahi katta (outstation me 25% advance katta hai).
2. Driver milte hi user app me "Pay now" dikhta hai.
3. Driver drop par pahunchta hai (`liveStatus: arrived`). Pay nahi hua ho to user app payment screen kholti hai.
4. Payment hote hi driver app me "Complete ride" khulta hai.
5. Driver ride complete karta hai. Uske baad customer rating aur tip deta hai.

---

## Driver app

### Fields

Driver ke har ride response me:

| Field | Matlab |
|---|---|
| `order.paymentStatus` | `paid` ya `pending` |
| `order.taxi.paymentPending` (bool) | Online ride hai aur payment nahi hua. Complete nahi hogi |
| `order.taxi.amountDue` (number) | Kitna lena hai. Pending na ho to `0` |
| `order.taxi.earningOnHold` (bool) | Purani ride jo is niyam se pehle bina payment complete ho gayi thi |

> **Zaroori:** `paymentMethod == "online"` dekhkar "Paid" na dikhayein. Paid sirf tab hai jab `paymentStatus == "paid"`.

### Drop par screen

```dart
final taxi = order['taxi'] as Map<String, dynamic>;
final pending = taxi['paymentPending'] == true;

if (pending) {
  // "Customer has not paid ₹{taxi['amountDue']} yet"
  // Buttons: "Show QR", "Cash received"
  // "Complete ride" button band
} else {
  // "Complete ride" button chalu
}
```

`pending` rahe tab tak `GET /delivery/rides/:rideId` ko 5 second me check kijiye, aur socket `ride:payment:received` aate hi turant. Payment aate hi Complete button khol dijiye.

### Complete API

`PATCH /delivery/rides/:rideId/complete`

Payment baaki ho to **409**:

```json
{
  "success": false,
  "code": "PAYMENT_PENDING",
  "message": "Customer has not paid ₹100 yet. Take the payment first: show the QR or collect cash."
}
```

`code` se pehchaniye, `message` ke text se nahi. Message dikhaiye aur QR / Cash ke button kholiye. Ride se bahar na jaiye.

`paymentMethod: "cash"` ya `collectedVia: "cash"` complete ke saath **tabhi** bhejiye jab driver ne sach me cash liya ho. Ise bhejne par ride cash ride ban jati hai.

### Payment lena

**QR / link**

- `POST /delivery/rides/:rideId/payment-link` se `shortUrl` milta hai, uska QR dikhaiye.
- `GET /delivery/rides/:rideId/payment-link/status` ko 4-5 second me check kijiye, `paid: true` aane tak.

**Cash**

- `PATCH /delivery/rides/:rideId/cash-collected` (body khaali). Ab unpaid online ride par bhi chalta hai.
- Pehle confirm dialog: "Kya aapko ₹X cash mil gaya?" Iske baad customer online pay nahi kar payega.
- Customer usi samay online pay kar chuka ho to **409** `This trip is already paid online - no cash to collect`. Cash na lein, ride dobara fetch kijiye.

### Socket events (dono pehle se hain)

| Event | Kya karein |
|---|---|
| `ride:payment:received` | `message` dikhaiye, ride fetch kijiye, Complete button kholiye |
| `driver:wallet:updated` | Wallet refresh kijiye, `notification` dikhaiye |

App background se wapas aaye to ride dobara fetch kijiye, event miss ho sakta hai.

---

## User app

### Pay button kab dikhana hai

```dart
final p = ride['driverPaymentCollection'] as Map<String, dynamic>?;
final paid = ['paid', 'captured', 'completed'].contains(p?['status']);
// GET /rides/:rideId me `cashCollectedAt` aata hai, list / active ride / socket me `cashCollected`.
final cashTaken = ride['cashCollected'] == true || ride['cashCollectedAt'] != null;
final showPay = ride['driverId'] != null &&
    ride['status'] != 'cancelled' &&
    !cashTaken &&
    !paid;
```

- Driver milne ke baad tracking screen par "Pay now" dikhaiye.
- `liveStatus == "arrived"` hote hi aur `showPay` true ho to payment screen khud kholiye: "Please pay so the driver can complete the trip".
- **Payment screen ride complete hone ka intezaar na kare.** Pehle payment hoga, tabhi ride complete hogi.

### Ride complete hone se pehle: kiraya

| Tareeka | API |
|---|---|
| Razorpay order | `POST /rides/:rideId/fare-payment/razorpay/order` (body `{ "useWallet": true }` ya `false`) |
| Razorpay verify | `POST /rides/:rideId/fare-payment/razorpay/verify` |
| Poora wallet se (**naya**) | `POST /rides/:rideId/fare-payment/wallet` (body khaali) |

- `useWallet` na bhejein to wallet ka paisa pehle lagta hai, baaki Razorpay se. Customer mana kare to `false` bhejiye.
- Order par **400** `Your wallet covers this payment. Please pay with wallet.` aaye to wallet wali API call kijiye.
- Wallet API par balance kam ho to **400** `Insufficient wallet balance`. Razorpay ka option dikhaiye.
- Wallet API ka button ek baar dabte hi band kijiye. Dobara call par paisa do baar nahi katta, **409** `This fare is already paid` aata hai. Ise success maaniye aur ride fetch kijiye.

### Ride complete hone ke baad: rating aur tip

- Bina tip: `PATCH /rides/:rideId/feedback` (`rating`, `comment`)
- Tip ke saath: `POST /rides/:rideId/complete-payment/razorpay/order` aur `/verify`, ya `POST /rides/:rideId/complete-payment/wallet`. Kiraya de chuke hain to sirf tip katta hai.

`complete-payment/...` wali API ride complete hone se **pehle nahi** chalti. Kiraye ke liye hamesha `fare-payment/...` use kijiye.

Verify, retry aur error ke niyam [flutter-razorpay-payment-guide.md](flutter-razorpay-payment-guide.md) me hain.

### Driver ne cash le liya ho

- `cashTaken` true hote hi Pay button hata dijiye.
- Order banate waqt **409** `The driver has already collected this fare` aaye to message dikhaiye aur ride fetch kijiye.
- Customer usi samay pay kar de, to paisa uske taxi wallet me wapas aata hai. Wallet dobara fetch kijiye.

---

## Outstation

Outstation ride wo hai jisme booking me `serviceType: "intercity"` jata hai.

### Niyam

- Booking par **25% advance** zaroori hai, Cash aur Online **dono** me. Advance ke bina ride banti hi nahi.
- Baaki 75% ride complete hone se pehle: Cash wali me cash / QR / app se, Online wali me app / wallet / QR (ya driver cash le le).
- Kiraya server nikalta hai. App ka bheja `fare` outstation me use nahi hota.
- Admin ne Taxi ka COD advance 25% se zyada rakha ho to wahi lagega. Isliye 25 app me hardcode na karein, response ka `percent` dikhaiye.

### 1. Kiraya aur advance dikhana (**naya API**)

`POST /rides/outstation-quote`: body wahi jo booking me jati hai. Isse kuch book nahi hota.

```json
{
  "pickup": [75.8577, 22.7196],
  "drop": [77.4126, 23.2599],
  "vehicleTypeId": "...",
  "transport_type": "intercity",
  "platformFee": 0,
  "scheduledAt": "2027-01-10T04:30:00.000Z",
  "intercity": {
    "tripType": "round_trip",
    "travelDate": "2027-01-10",
    "returnDate": "2027-01-12"
  }
}
```

`pickup` aur `drop` me pehle longitude, phir latitude. Response ka `data`:

| Field | Matlab |
|---|---|
| `fare` | Total kiraya |
| `percent` | Advance kitna % |
| `advanceAmount` | Abhi dena hai |
| `remainingAmount` | Ride complete hone se pehle dena hai |
| `pricing` | Hisaab: `tripType`, `days`, `chargeableKm`, `ratePerKm`, `baseFare`, `distanceFare`, `timeFare`, `driverAllowance`, `serviceTax`, `total` |
| `cashAllowed` | `false` ho to Cash option na dikhaiye (COD band hai, ya baaki cash driver ki cash limit se zyada hai) |

Round trip me `returnDate` **zaroori** hai, kyunki kiraya dino ke hisaab se lagta hai:

| 400 ka `details.code` | Kya karein |
|---|---|
| `RETURN_DATE_REQUIRED` | Return date maangiye |
| `RETURN_DATE_INVALID` | Return date travel date se pehle ki hai |

Round trip me har din ka minimum km aur driver bhatta judta hai, isliye `pricing.days`, `chargeableKm` aur `driverAllowance` customer ko saaf dikhaiye.

### 2. Booking aur advance

`POST /rides`: quote wali body + `pickupAddress`, `dropAddress`, `serviceType: "intercity"`, `paymentMethod` (`cash`, `online` ya `wallet`), aur `useWallet` (optional).

**Zaroori: response me ab turant ride nahi aati, Online me bhi.** Pehle `data.requiresPayment` check kijiye:

```dart
final data = res['data'];
if (data['requiresPayment'] == true) {
  // data['checkoutId'], data['advanceAmount'], data['remainingAmount'],
  // data['razorpay'] => { keyId, orderId, amount, currency }
  // Razorpay kholiye, phir verify call kijiye
} else {
  // data['ride']: poora advance wallet se kat gaya, ride ban gayi
}
```

`POST /rides/cod-advance/verify` (Cash aur Online dono me yahi), body: `checkoutId`, `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`. Response me `data.ride` aati hai.

- Cash allowed na ho aur phir bhi `paymentMethod: "cash"` bheja to **400**, `details.code: "CASH_LIMIT"`. Online chunwaiye.
- Advance 30 minute ke andar dena hota hai. Uske baad pay hua to paisa wallet me jata hai aur **409** aata hai.
- Customer Razorpay band kar de to ride nahi banti aur kuch nahi katta.
- Payment ke baad app band ho jaye to server ride khud bana deta hai. App khulne par ride list fetch kijiye, dobara book na karwaiye.

### 3. Driver ka intezaar

Shuru me drivers ko turant request jati hai. Koi na le to booking cancel **nahi** hoti, driver app ki Scheduled Rides list me rehti hai. User app ko tab `rideSearchUpdate` event me `isOutstationPending: true` milta hai: loader hata kar "Booking confirmed, waiting for a driver" dikhaiye.

| Pickup kab hai | Driver na mile to kab cancel |
|---|---|
| Abhi | 3.5 ghante baad |
| Aage ki tareekh | **Pickup se 2 ghante pehle** |
| 5.5 ghante ke andar | 3.5 ghante baad, par pickup se 30 minute pehle tak hi |

Example: 5 din baad ki booking ab 3.5 ghante me cancel nahi hoti, pickup se 2 ghante pehle tak driver ka intezaar karti hai.

Cancel hone par `rideCancelled` aur `rideRefundProcessed` event aate hain. **Poora advance Buddy Wallet me** wapas aata hai, bank me nahi.

Customer driver milne se pehle cancel kar sakta hai (advance wallet me wapas). Driver milne ke baad nahi.

### 4. Driver app

- List: `GET /delivery/rides/scheduled`. Accept: `POST /delivery/rides/:rideId/accept`.
- Card par `order.intercity` se `tripType`, `returnDate` aur `pricing` (din, km, driver bhatta) dikhaiye.
- `order.cod` me advance ka hisaab hai: `advanceAmount` (customer de chuka), `remainingAmount` (baaki).
- Cash wali me `amountToCollect` lena hai. Online wali me `taxi.paymentPending` aur `taxi.amountDue` dekhiye. **Poora kiraya na maangiye, sirf baaki.**
- Start (OTP), drop aur complete normal ride jaise hain. Baaki paisa aaye bina online ride complete nahi hoti (409 `PAYMENT_PENDING`).

### 5. Customer pickup par na aaye (**naya**)

Driver pickup par pahunchkar **30 minute** intezaar kare aur customer na aaye, to driver ride cancel kar sakta hai. Advance customer ko **wapas nahi** milta, commission kaat kar **driver ko** milta hai.

30 minute driver ke pahunchne se ginte hain. Driver booking time se pehle pahunche to booking time se.

**Driver app**

- `order.taxi.noShowAvailableAt` (time ya `null`). `null` ho to button na dikhaiye. Time aane tak button band rakhiye aur timer dikhaiye.
- `POST /delivery/rides/:rideId/no-show` (body khaali). Pehle confirm dialog lagaiye. Response me `compensation` = driver ko mila amount.
- **409** aaye to `message` dikhaiye: abhi intezaar baaki hai, driver pickup se 500 m se door hai, ya location purani hai. Isliye pickup par khade rehte hue bhi location bhejte rahiye.

**User app**

- Booking se pehle saaf likhiye: "Driver ke pahunchne ke 30 minute me nahi aaye to advance wapas nahi milega."
- Driver pahunchte hi push aata hai (`type: ride_pickup_arrived`). Screen par 30 minute ka timer dikhaiye.
- Cancel hone par `rideCancelled` event aata hai aur `ride.cod.advanceStatus` `forfeited` hota hai. Ise "Advance not refunded" dikhaiye, "Refunded" nahi.

### 6. User app me baaki payment

Pay button aur `fare-payment` wali API upar jaisi hi hain, amount khud sirf baaki ka aata hai. Screen par dikhaiye: Total, Advance paid, Remaining (`ride.cod.advanceAmount`, `ride.cod.remainingAmount`).

---

## Test

1. Online ride, ride ke dauran pay: driver ka Complete button khule aur ride complete ho.
2. Online ride, bina pay complete: 409 `PAYMENT_PENDING`, ride khuli rahe.
3. Test 2 ke baad customer Razorpay se pay kare: 5 second me Complete khule, driver ko kamai ek hi baar mile.
4. Test 2 ke baad customer wallet se pay kare: wahi result, wallet se ek hi baar kate.
5. Test 2 ke baad driver QR dikhaye: wahi result.
6. Test 2 ke baad driver "Cash received" dabaye: ride complete ho, sirf commission kate, user app se Pay button hate.
7. Customer pay kar chuka ho, phir driver "Cash received" dabaye: 409 dikhe.
8. Payment ke turant baad user app kill karein: driver ka Complete phir bhi khule.
9. Ride complete hone ke baad rating + tip: sirf tip kate.
10. Normal cash ride aur parcel: sab pehle jaisa.

**Outstation**

11. Online outstation: booking par 25% advance maange, pay kiye bina ride na bane.
12. Cash outstation: wahi 25% advance, drop par sirf baaki 75%.
13. Round trip bina return date: `RETURN_DATE_REQUIRED`.
14. Round trip 3 din: quote me `days: 3`, driver bhatta aur minimum km jude hon.
15. Quote ka `fare` aur bani hui ride ka `fare` ek ho.
16. 2 din baad ki booking 4 ghante baad bhi `searching` me rahe.
17. Driver milne se pehle cancel: poora advance wallet me aaye.
18. Driver pickup par 30 minute se pehle "Customer nahi aaya" dabaye: 409. 30 minute baad: ride cancel, advance driver ko (commission kaat kar).
19. Advance pay karke app kill karein: ride list me ride dikhe, sirf ek.
