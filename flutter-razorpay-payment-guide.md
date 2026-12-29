# Flutter (user app, driver app): Razorpay payment guide

Backend ab **live** Razorpay par hai. Razorpay khud bhi server ko webhook bhejta hai, isliye app band ho jaye tab bhi payment poora hota hai.

**API ke URL, request aur response fields nahi badle.** Neeche ke rules app me check kijiye.

## 1. Key app me hardcode na karein

Har order API ke response me key aati hai (`razorpay.key` ya `keyId`). Wahi use kijiye. App me kahin `rzp_test_...` ya `rzp_live_...` likha ho to hata dijiye. Key secret app me kabhi nahi aana chahiye.

`amount` paise me aata hai. Use waise hi Razorpay ko dijiye, dobara 100 se multiply na karein.

## 2. Payment success ke baad verify zaroor call karein

| Payment | Verify API |
|---|---|
| Food order | `POST /api/v1/food/orders/verify-payment` |
| Quick Commerce order | `POST /api/v1/quick-commerce/checkout/verify-payment` |
| Food wallet top-up | `POST /api/v1/food/user/wallet/topup/verify` |
| Membership | `POST /api/v1/membership/verify` |
| Rider cash deposit (driver app) | `POST /api/v1/food/delivery/wallet/deposit/verify` |
| Taxi wallet top-up | `POST /api/v1/taxi/users/wallet/razorpay/verify` |
| Taxi ride, cash advance | `POST /api/v1/taxi/rides/cod-advance/verify` |
| Taxi parcel, cash advance | `POST /api/v1/taxi/deliveries/cod-advance/verify` |
| Taxi ride fare | `POST /api/v1/taxi/rides/:rideId/fare-payment/razorpay/verify` |
| Taxi ride complete + tip | `POST /api/v1/taxi/rides/:rideId/complete-payment/razorpay/verify` |
| Taxi sirf tip | `POST /api/v1/taxi/rides/:rideId/tip/razorpay/verify` |

Body wahi hai jo aap abhi bhejte hain.

## 3. Verify fail ho to "Payment failed" na dikhayein

Success callback aa chuka hai, matlab paisa kat gaya hai.

- **Network error, timeout ya 5xx:** wahi verify call same body ke saath 2-3 baar dobara kijiye. Dobara call karna safe hai: order ya wallet credit double nahi hota.
- **4xx:** server ka `message` jaisa hai waisa dikhaiye. Usme likha hota hai ki paisa wallet me wapas aaya ya nahi.
- Uske baad order list / ride / wallet dobara fetch kijiye. Webhook ne order pehle hi bana diya ho sakta hai.
- Naya payment tab tak shuru na karein jab tak ye refresh na ho jaye.

Verify me ab **5 second tak** lag sakte hain (jab webhook usi waqt order bana raha ho). Timeout kam se kam **30 second** rakhiye aur loader dikhaiye.

```dart
Future<Map<String, dynamic>> verifyWithRetry(
  Future<Map<String, dynamic>> Function() verify,
) async {
  for (var attempt = 1; ; attempt++) {
    try {
      return await verify();
    } on DioException catch (e) {
      final code = e.response?.statusCode;
      final retryable = code == null || code >= 500;
      if (!retryable || attempt == 3) rethrow;
      await Future.delayed(Duration(seconds: attempt * 2));
    }
  }
}
```

## 4. Checkout cancel kab karein (Food aur Quick Commerce)

| API | Body |
|---|---|
| `POST /api/v1/food/orders/checkout/:checkoutId/cancel` | - |
| `POST /api/v1/quick-commerce/checkout/cancel` | `{ "checkoutId": "..." }` |

Cancel **sirf tab** call kijiye jab Razorpay ki screen band ho chuki ho aur payment na hua ho.

- Ek attempt fail hua par Razorpay ki screen khuli hai (customer retry kar sakta hai): cancel **na** karein.
- Success callback aa gaya: cancel **kabhi na** karein, verify fail ho tab bhi nahi.
- App crash ho ya cancel call na ho paye: koi baat nahi, checkout 30 minute me khud expire ho jata hai.

Cancel hone ke baad payment aa jaye (UPI late success), to order nahi banta. Paisa customer ke wallet me aata hai. Isliye wallet screen khulne par balance hamesha dobara fetch kijiye.

Agar QC me WebView wala Razorpay use hota hai to web side ka fix backend team ne kar diya hai.

## 5. Taxi

- **Ride complete payment:** order banate waqt bhi (`POST /api/v1/taxi/rides/:rideId/complete-payment/razorpay/order`) `rating` aur `tipAmount` sahi bhejiye. App band ho gayi to server isi rating se ride poori karega.
- **Fare payment:** ride cancel ho chuki ho ya cash le liya gaya ho, to paisa rider ke **taxi wallet** me wapas aata hai.
- **Sirf tip** (`/tip/razorpay/...`) webhook se poora **nahi** hota. Isme verify ka retry (section 3) sabse zaroori hai. `paymentId`, `orderId` aur `signature` phone me save rakhiye, aur app dobara khulne par verify bhej dijiye.

**Driver app, QR / payment link:** customer ke pay karte hi server ride ko paid mark karta hai. `GET /api/v1/taxi/delivery/rides/:rideId/payment-link/status` par `paid: true` aane tak check karte rahiye, jaisa abhi hai.

## 6. Test

Live keys par **asli paisa katta hai**, chhoti amount se test kijiye.

1. Food aur QC: online order karein. Order ek hi bane.
2. Pehla UPI attempt fail karein, usi screen par dobara pay karein. Order banna chahiye.
3. Payment success hote hi app kill karein, 1 minute baad kholein. Order dikhna chahiye.
4. Payment ke waqt internet band karein, phir chalu karein. Verify retry ho aur order double na ho.
5. Razorpay screen back button se band karein. Order na bane, paisa na kate.
6. Food wallet aur taxi wallet top-up: balance ek hi baar badhe, app kill karke bhi.
7. Cash order with advance: order par baaki cash hi due dikhe, "paid" nahi.
8. Taxi fare online pay karke app kill karein: ride paid dikhe, driver ko "Do not collect cash" mile.
