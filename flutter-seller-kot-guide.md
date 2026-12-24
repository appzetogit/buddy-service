# Flutter: Seller (QC) KOT print

Restaurant app jaisa hi KOT, ab QC seller ke liye. Server slip ki lines banake deta hai — app ko sirf print karna hai (same code jo restaurant KOT ke liye hai, bas endpoint alag).

## API
`POST /api/v1/seller/orders/:orderId/kot`  (seller token, `Authorization: Bearer ...`)

- `:orderId` = seller order list wala `orderId` (jaise `QC-1001`) ya order ka `_id`.
- Body: `{ "width": 58 }` ya `{ "width": 80 }` (default 80). Paper size printer ke hisaab se app me save karo (SharedPreferences), seller ek baar chune.

Response:
```json
{ "success": true, "message": "KOT ready",
  "result": { "kot": {
    "orderId": "QC-1001", "width": 58, "columns": 24, "itemCount": 2, "reprint": false,
    "lines": [ { "text": "  SOOPERBUDDY", "style": "bold" }, { "text": "------------------------", "style": "normal" } ],
    "text": "poora slip plain text"
  } } }
```
(Response `data.kot` me bhi milta hai; dono same hain.)

## Print kaise karna hai
- `lines` ko upar se neeche ek-ek line print karo. `style == "bold"` ho to **bold** (ESC/POS bold ya bold monospace font); baaki normal.
- Line me spaces already daale hue hain (centre alignment) — **trim mat karna, left-align + monospace font** use karo.
- `columns` = ek line me characters (58mm → 24, 80mm → 36). Isse zyada kabhi nahi aata, wrap karne ki zaroorat nahi.
- Web me yeh style use hoti hai: monospace (Courier New), 3.3mm font, bold wali lines extra bold. Thermal printer me double-strike / bold on rakho taaki text dark aaye.
- Print ke baad 3–4 blank lines feed + cut.

## Slip me kya aata hai
Header `SOOPERBUDDY` + seller ki shop ka naam, Order ID, date-time, (cancelled ho to `*** CANCELLED - DO NOT PACK ***`), customer ka naam, `Total Items`, items (`2 x Milk (1 L)`, item note), customer ka note, **PICKUP OTP** (rider ko dikhane ke liye) aur sabse neeche "Thank you for choosing SooperBuddy". Isme price, phone number ya address nahi aata. Sirf **is seller ke items** aate hain (multi-seller order me dusre seller ke nahi).

## Reprint
Har baar API call karne par print count badhta hai; dobara print par slip par `*** REPRINT n ***` aata hai. Isliye sirf tabhi call karo jab seller sach me print dabaye (preview ke liye alag call mat karo).

## Errors
`404 Order not found` — order is seller ka nahi ya payment pending hone se seller ko dikhta nahi.

## PICKUP OTP kab aata hai
OTP ab KOT print ya accept par hi ban jata hai (neeche "PICKUP OTP (update)" dekho).

## Slip ka layout (server banata hai — app me kuch hard-code mat karo)
```
      SOOPERBUDDY            <- bold
     <Seller ki shop ka naam>  <- bold
   MARKETPLACE ORDER
========================
Order ID: QC-1001          <- bold
24 Dec 2026 at 02:15 PM
Name: <customer>
Total Items: 3
------------------------
2 x Milk (1 L)             <- bold
------------------------
Notes: ...
     PICKUP OTP: 4821      <- bold (rider se pickup ke time ye OTP verify hota hai)
  Share OTP with Rider
------------------------
   Thank you for choosing  <- bold
        SooperBuddy
```
**App me kya badalna hai:** sirf `lines` ko jaisa aaye waisa print karo (upar wala text server se aata hai, isliye shop ka naam / thank-you / OTP ke liye alag code nahi chahiye). Agar app abhi `kot.text` ya `lines` ke alawa header/footer khud jodta hai to hata do, warna double aayega.

## PICKUP OTP (update)
Ab OTP **KOT print karte hi ban jata hai** (agar pehle se nahi tha) — Ready dabane ka wait nahi. Seller accept (`confirmed`/`preparing`/`packed`) karta hai tab bhi `PUT /seller/orders/:orderId/status` ke response me `result.pickupOtp` aata hai.
- Seller ke order card/detail me `OTP: xxxx` dikhao jab `pickupOtp` khali na ho aur `pickupOtpVerified == false` (orders list API `GET /seller/orders` me har order par ye dono fields aate hain).
- KOT print ke baad orders list dobara fetch karo, taaki card par OTP aa jaye.
- Rider ko OTP seller se hi milta hai; rider app me OTP pickup confirm par bhejna hota hai (pehle jaisa).

## Print weight (update)
Web KOT ab halka kar diya hai: `normal` lines normal weight me, sirf `style == "bold"` lines bold. App me bhi yahi rakho — har line bold/double-strike mat karo (text dhundhla/dark ho jata hai).
