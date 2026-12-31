# Flutter: GST sirf GST number wale restaurant aur seller ka

**User app**, **restaurant app** aur **seller app** ke liye. Driver app me kuch nahi badla.

- **Outlets:** main restaurant ya seller ka GST number uske un outlets par bhi lag jata hai jinka apna number nahi hai. Outlet ka apna number ho to wahi rehta hai. Ye server karta hai, app me kuch nahi karna. Card har outlet ka apna status dikhaye.
- **Food** ka hissa pehle hai.
- **Marketplace (seller)** ka hissa neeche hai: [Marketplace](#marketplace-seller).

Purani guide `flutter-gst-on-charges-guide.md` ke fields wahi hain. Ye uske upar naya rule hai.

## Rule

| Restaurant | Food par GST | Packaging par GST | Delivery aur platform fee par GST |
|---|---|---|---|
| GST number **nahi** hai | nahi | nahi | haan (ye platform ka charge hai) |
| GST number hai | haan | haan | haan |

- Onboarding me GST number na diya ho, to food par GST nahi lagta.
- Baad me restaurant ya admin number jod de, to **naye orders** par lagna shuru ho jata hai. Purane orders nahi badalte.
- Saara hisaab server karta hai. **App me GST calculate na karein.**

Example: ₹200 food, ₹20 packaging, ₹50 delivery, ₹10 platform fee. GST: food 5%, packaging 5%, delivery 18%, platform 18%.

| | GST number nahi | GST number hai |
|---|---|---|
| Food GST | ₹0 | ₹10 |
| Packaging GST | ₹0 | ₹1 |
| Delivery GST | ₹9 | ₹9 |
| Platform fee GST | ₹2 | ₹2 |
| **Total GST** | **₹11** | **₹22** |
| **Customer dega** | **₹291** | **₹302** |

## User app

### Cart, order detail, tracking, bill

`pricing` ke wahi fields use karein:

```json
"pricing": {
  "tax": 11, "foodTax": 0, "feeGst": 11,
  "deliveryGst": 9, "platformFeeGst": 2, "packagingGst": 0,
  "total": 291
}
```

GST ki line aise dikhayein:

| Kab | Kya dikhayein |
|---|---|
| `tax` = 0 | GST ki line **mat** dikhayein |
| `foodTax` = 0, `packagingGst` = 0 aur `feeGst` > 0 | "GST (on delivery & platform fee)" |
| Baaki sab | "GST" |

- Amount hamesha `tax` hi dikhayein, aur total ke liye `total`.
- Server ka bill aane se pehle app apna estimate dikhata ho, to usme **food aur packaging par GST na jodein**. App ko pata nahi hota ki restaurant ka GST hai ya nahi.
- Dish ke card ya menu par GST kahin likha ho to hata dein.

### Ek order me kai restaurant (cart ka bill)

Cart ke bill ki `pricing.restaurantGroups` me har restaurant ka alag GST aata hai:

```json
"restaurantGroups": [
  { "restaurantId": "...", "restaurantName": "A", "subtotal": 200, "gstApplied": false, "gstRate": 0, "foodGst": 0, "packagingGst": 0 },
  { "restaurantId": "...", "restaurantName": "B", "subtotal": 300, "gstApplied": true, "gstRate": 5, "foodGst": 15, "packagingGst": 1 }
]
```

Restaurant-wise detail dikhani ho to hi use karein. Total GST ke liye `pricing.tax` hi hai.

## Restaurant app

### 1. Onboarding

GST pehle ki tarah optional hai. "GST registered?" ke neeche ye likhein:

> Customers pay GST on your food only when you give a GST number. You can add it later too.

### 2. "GST on your food" card (Billing ya Profile me)

**Status:** `GET /api/v1/food/restaurant/verification` (`Authorization: Bearer <token>`)

`data.items` me `key: "gst"` wala item dekhein:

```json
{ "key": "gst", "label": "GST certificate", "required": false, "done": false, "number": "", "image": "" }
```

- `number` khaali: **"Not applied"** dikhayein, saath me number jodne ka form.
- `number` me 15 character ka sahi GSTIN: **"Applied"** aur number dikhayein. Form na dikhayein.

**Number jodna:** `PUT /api/v1/food/restaurant/verification/gst`

```json
{ "number": "05ABCDE1234F1Z5", "url": "https://.../certificate.jpg" }
```

- `number` aur `url` dono zaroori hain. `url` = certificate ki photo ya PDF, jo pehle wale upload API se aata hai.
- Response wahi hai jo GET me aata hai. Usi se card refresh karein.
- Number check: `^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$` (bade akshar).

| Status | Kab | Kya karein |
|---|---|---|
| 400 | Number galat, ya certificate nahi | Server ka `message` dikhayein |
| 409 | GST pehle se jama hai | "Contact admin to change it" dikhayein |

### 3. Billing, statement, invoice

Jis restaurant ka GST number nahi hai, uske liye GST ₹0 aayega. **0 ho to GST ki line na dikhayein.**

- Billing: `customerPayments.gstCollected`
- Finance: `invoiceSummary.taxes`

Dono me ab sirf isi restaurant ke food aur packaging ka GST aata hai. Pehle delivery aur platform fee ka GST bhi jud jata tha.

Restaurant ka payout GST se nahi badalta.

# Marketplace (seller)

Food wala hi rule sellers par bhi lagta hai.

| Seller | Product par GST | Packaging par GST | Delivery, platform aur handling fee par GST |
|---|---|---|---|
| GST number **nahi** hai | nahi | nahi | haan (ye platform ke charge hain) |
| GST number hai | haan, category ke % se | haan | haan |

Example: ₹200 ka product (12% category), ₹10 packaging, ₹50 delivery, ₹10 platform fee. Charges par GST 10%.

| | GST number nahi | GST number hai |
|---|---|---|
| Product GST | ₹0 | ₹24 |
| Packaging GST | ₹0 | ₹1 |
| Delivery + platform fee GST | ₹6 | ₹6 |
| **Total GST** | **₹6** | **₹31** |
| **Customer dega** | **₹276** | **₹301** |

## User app: Marketplace cart, checkout, order detail

Bill `POST /api/v1/quick-commerce/checkout/preview` ke `result` me aata hai. Order detail me yahi fields `pricing` me hain:

```json
{
  "gst": 6, "itemGst": 0, "feeGst": 6,
  "deliveryGst": 5, "platformFeeGst": 1, "packagingGst": 0, "handlingGst": 0,
  "total": 276
}
```

| Kab | Kya dikhayein |
|---|---|
| `gst` = 0 | GST ki line **mat** dikhayein |
| `itemGst` = 0, `packagingGst` = 0 aur `feeGst` > 0 | "GST (on delivery & platform fee)". `handlingGst` > 0 ho to "GST (on delivery, platform & handling fee)" |
| Baaki sab | "GST" |

- Amount hamesha `gst`, aur total ke liye `total`.
- **App category ke % se product ka GST khud na jode**, na packaging ka. App ko pata nahi hota ki seller ka GST hai ya nahi. Server ka bill aane tak sirf charges ka GST dikhayein, ya loading.
- Product page ya card par "+ GST" likha ho to hata dein.
- **Return:** refund me sirf usi item ka GST wapas aata hai. Seller ka GST nahi hai to `taxShare` 0 aayega. 0 ho to line na dikhayein.

## Seller app

### Onboarding

GST pehle ki tarah optional hai. "GST registered" ke neeche ye likhein:

> Customers pay GST on your products only when you give a GST number. You can add it later too.

### "GST on your products" card (Billing me)

**Status:** `GET /api/v1/seller/verification`: `data.items` me `key: "gst"` wala item.
Sahi GSTIN ho to "Applied", warna "Not applied" aur form.

**Number jodna:** `PUT /api/v1/seller/verification/gst`

```json
{ "number": "05ABCDE1234F1Z5" }
```

- Seller ke liye **sirf number** chahiye, certificate nahi. (Restaurant me certificate bhi chahiye.)
- `needsImage` field dekhkar tay karein: `true` ho tabhi certificate maangein.
- Number save hote hi naye orders par GST lagta hai.
- 409 = sahi GST number pehle se jama hai. "Contact admin to change it" dikhayein.
- Pehle se galat number (jaise 14 character) pada ho, to seller isi API se sahi number daal sakta hai.

Seller **Profile** se GST number badle to pehle ki tarah admin ki manzoori lagti hai.

### Billing aur invoice

`GET /api/v1/seller/billing` ke `customerPayments.gstCollected` me ab isi seller ke product aur packaging ka GST aata hai. Pehle ye hamesha 0 aata tha. **0 ho to line na dikhayein.** Seller ka payout GST se nahi badalta.

---

## Release se pehle test

- [ ] Bina GST number wala restaurant: cart me food par GST nahi, label "GST (on delivery & platform fee)".
- [ ] GST number wala restaurant: label "GST", amount `tax` ke barabar.
- [ ] `tax` = 0 par GST ki line gayab.
- [ ] Restaurant app se GST number jodein, phir naya order karein: GST lage.
- [ ] Purana order kholein: uska bill wahi rahe.
- [ ] Marketplace, bina GST number wala seller: product par GST nahi, aur app ka total server ke `total` ke barabar.
- [ ] Marketplace, GST number wala seller: category ke % se GST lage.
- [ ] Seller app se GST number jodein, phir naya order karein: GST lage.
- [ ] Bina GST wale item ka return: refund me GST na ho.
