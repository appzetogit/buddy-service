# Flutter (user app, driver app): Taxi online payment aur driver ki kamai

Base URL: `https://sooperbuddy.in/api/v1/taxi`. Har call me `Authorization: Bearer <token>`.

Ye ride, parcel aur outstation, teeno par lagta hai.

## Kya badla

Online ride me customer baad me pay kar sakta hai, ye pehle jaisa hi hai. **Naya niyam:** customer ne pay nahi kiya, to ride complete ho jayegi par **driver ki kamai hold par rahegi**. Payment aate hi kamai apne aap wallet me aati hai.

| Kab pay hua | Driver ki kamai |
|---|---|
| Ride complete hone se pehle | Complete hote hi |
| Ride complete hone ke baad | Payment aate hi |
| Driver ne cash le liya | Cash ride ki tarah: sirf commission wallet se katega |
| Abhi tak nahi | Hold par |

Cash ride me kuch nahi badla. Purane URL, request aur response fields wahi hain, sirf neeche ke naye fields jude hain.

## Driver app

### Naye fields

Driver ke har ride response me `order.taxi` ke andar:

| Field | Matlab |
|---|---|
| `paymentPending` (bool) | Online ride hai aur customer ne abhi pay nahi kiya |
| `amountDue` (number) | Kitna lena baaki hai. Pending na ho to `0` |
| `earningOnHold` (bool) | Ride complete hai, par kamai payment ka intezaar kar rahi hai |

`order.paymentStatus` pehle se hai: `paid` ya `pending`.

> **Zaroori:** `paymentMethod == "online"` dekhkar "Paid" na dikhayein. Paid sirf tab hai jab `paymentStatus == "paid"`.

### Drop par screen

```dart
final taxi = order['taxi'] as Map<String, dynamic>;
final paid = order['paymentStatus'] == 'paid';
final pending = taxi['paymentPending'] == true;

if (paid) {
  // "Paid online - nothing to collect"
} else if (pending) {
  // "Customer has not paid ₹{taxi['amountDue']} yet. Your earning is added after payment."
  // Buttons: "Show QR", "Cash received", "Complete ride"
} else {
  // Cash ride: abhi jaisa hai waisa hi
}
```

Driver ko samjhayein ki customer ke utarne se **pehle** payment le le. Complete button band na karein, ride unpaid bhi complete ho sakti hai.

### Unpaid online ride me payment lene ke raste

Dono ride complete hone se pehle aur complete hone ke baad (jab tak `earningOnHold` true hai) chalte hain.

**1. QR / link**

- `POST /delivery/rides/:rideId/payment-link` se `shortUrl` milta hai, uska QR dikhaiye.
- `GET /delivery/rides/:rideId/payment-link/status` ko 4-5 second me check kijiye, `paid: true` aane tak.

**2. Cash**

- `PATCH /delivery/rides/:rideId/cash-collected` (body khaali)
- Ye ab unpaid online ride par bhi chalta hai. Ride cash ride ban jati hai.
- Isi beech customer online pay kar chuka ho to **409** aata hai: `This trip is already paid online - no cash to collect`. Message dikhaiye, cash na lein, ride dobara fetch kijiye.

Cash button par confirm dialog lagaiye: "Kya aapko ₹X cash mil gaya?" Galti se dabane par customer se dobara online paisa nahi liya ja sakega.

### Complete hone ke baad

- `earningOnHold == true` ho to "Ride completed. Earning on hold until the customer pays" dikhaiye. `riderEarning` ko "wallet me aa gaya" na dikhaiye.
- Is screen par bhi "Show QR" aur "Cash received" rakhiye.
- Trip history me hold wali ride ki kamai `0` aati hai, payment ke baad asli amount.

### Socket events (dono pehle se hain)

| Event | Kya karein |
|---|---|
| `ride:payment:received` | `message` dikhaiye, ride fetch kijiye, QR / cash button hataiye |
| `driver:wallet:updated` | Wallet refresh kijiye. `notification.title` aur `notification.body` dikhaiye |

App background se wapas aaye to ride aur wallet dobara fetch kijiye, event miss ho sakta hai.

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
- Online ride me ride khatam hote hi payment screen kholiye. Screen band ho jaye to app dobara khulne par, aur ride history me bhi, "Payment pending" ke saath Pay button dikhaiye.

### Kaun si API kab

| Kab | Order | Verify |
|---|---|---|
| Driver milne ke baad, sirf kiraya | `POST /rides/:rideId/fare-payment/razorpay/order` | `POST /rides/:rideId/fare-payment/razorpay/verify` |
| Ride complete hone ke baad, rating + tip ke saath | `POST /rides/:rideId/complete-payment/razorpay/order` | `POST /rides/:rideId/complete-payment/razorpay/verify` |
| Ride complete hone ke baad, wallet se | `POST /rides/:rideId/complete-payment/wallet` | zaroorat nahi |

`complete-payment` tabhi chalta hai jab rating abhi nahi di gayi. Rating pehle ja chuki ho (**409** `Feedback already submitted for this ride`) to `fare-payment` wali API se pay karwaiye. Isliye unpaid online ride me rating ko payment ke saath hi bhejiye, akele `/feedback` se nahi.

Verify, retry aur error ke niyam [flutter-razorpay-payment-guide.md](flutter-razorpay-payment-guide.md) me hain.

### Driver ne cash le liya ho

- `cashTaken` true hote hi Pay button hata dijiye.
- Order banate waqt **409** `The driver has already collected this fare` aaye to message dikhaiye aur ride fetch kijiye.
- Customer usi samay pay kar de, to paisa uske taxi wallet me wapas aata hai. Wallet dobara fetch kijiye.

## Test

1. Online ride, ride ke dauran pay: complete hote hi driver ko kamai mile.
2. Online ride, bina pay complete: driver wallet na badhe, `earningOnHold` true ho.
3. Test 2 ke baad customer pay kare: kamai **ek hi baar** aaye, hold hat jaye.
4. Test 2 ke baad driver QR dikhaye aur customer pay kare: wahi result.
5. Test 2 ke baad driver "Cash received" dabaye: sirf commission kate, user app se Pay button hate.
6. Customer pay kar chuka ho, phir driver "Cash received" dabaye: 409 dikhe.
7. Payment ke turant baad user app kill karein: driver ko phir bhi kamai mile.
8. Normal cash ride: sab pehle jaisa.
