# Flutter (user app, driver app): Taxi online payment

Base URL: `https://sooperbuddy.in/api/v1/taxi`. Har call me `Authorization: Bearer <token>`.

Ye ride, parcel aur outstation, teeno par lagta hai.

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

1. Customer "Online" chunkar ride book karta hai. Abhi kuch nahi katta.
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
