# Flutter (restaurant app): item-wise commission

Ye sirf **restaurant app** ke liye hai. User app aur driver app me **kuch nahi** badalna.

## Kya badla

Pehle poore restaurant par ek hi commission lagta tha. Ab admin kisi dish ya add-on par **alag commission** bhi laga sakta hai.

- Jis item par alag commission set hai, us par wahi lagta hai.
- Baaki sab items par restaurant wala commission.
- Customer ka bill **nahi** badalta.

Example: restaurant ka commission 10% hai. Admin ne Burger par 20% aur Dip (add-on) par ₹5 per piece set kiya.

| Item | Amount | Rate | Commission |
|---|---|---|---|
| Burger x1 | ₹200 | 20% | ₹40 |
| Dip x2 | ₹60 | ₹5 per piece | ₹10 |
| Baaki items (Roti x4) | ₹40 | 10% | ₹4 |
| **Total** | **₹300** | | **₹54** |

Restaurant ko milega: ₹300 - ₹54 = **₹246**.

Saara hisaab server karta hai. **App me commission calculate na karein.**

## 1. Order detail (naya field)

Order list aur order detail me `restaurantEarnings` ke andar naya `commissionLines` aata hai:

```json
"restaurantEarnings": {
  "foodAmount": 300,
  "packagingFee": 0,
  "commission": 54,
  "commissionLines": [
    { "name": "Burger", "quantity": 1, "amount": 200, "type": "percentage", "value": 20, "commission": 40 },
    { "name": "Dip", "quantity": 2, "amount": 60, "type": "amount", "value": 5, "commission": 10 },
    { "name": "Other items", "quantity": null, "amount": 40, "type": "percentage", "value": 10, "commission": 4 }
  ],
  "discount": 0,
  "payout": 246
}
```

- `commissionLines` **hamesha nahi aata**. Sirf tab aata hai jab order me alag commission wala item ho. Na aaye to pehle jaisa sirf total `commission` dikhayein. Purane orders me bhi nahi aayega.
- `quantity: null` wali line = baaki saare items milakar.
- `type: "percentage"` ho to "20% of ₹200" dikhayein.
- `type: "amount"` ho to "₹5 per piece". Lekin `quantity: null` wali line me iska matlab "₹ per order" hai.
- "Commission" row ke neeche ye lines dikhayein. In sabka total hamesha `commission` ke barabar hota hai.

## 2. "Your commission rates" screen (nayi API)

`GET /api/v1/food/restaurant/commission` (`Authorization: Bearer <token>`)

```json
{
  "success": true,
  "message": "Commission fetched",
  "data": {
    "defaultCommission": { "type": "percentage", "value": 10 },
    "items": [
      { "_id": "...", "restaurantId": "...", "kind": "food", "name": "Burger", "categoryName": "Fast Food", "price": 200,
        "commission": { "type": "percentage", "value": 20, "own": true } },
      { "_id": "...", "restaurantId": "...", "kind": "addon", "name": "Dip", "categoryName": "Add-ons", "price": 30,
        "commission": { "type": "amount", "value": 5, "own": true } },
      { "_id": "...", "restaurantId": "...", "kind": "food", "name": "Roti", "categoryName": "Breads", "price": 10,
        "commission": { "type": "percentage", "value": 10, "own": false } }
    ]
  }
}
```

- `own: true` = is item ka alag commission hai. `own: false` = restaurant wala.
- Billing ya Finance screen par dikhayein: upar restaurant ka commission, neeche sirf `own: true` wale items.
- Restaurant ise **badal nahi sakta**. Sirf admin badal sakta hai, isliye edit button na dein.

## Jo nahi badla

- `commission`, `payout`, `restaurantPayout`, wallet, statement aur billing ke fields wahi hain. Bas number me ab item wala commission shaamil hai. Isliye purani app bhi sahi total dikhayegi.
- Naya rate sirf **naye orders** par lagta hai. Purane orders ka hisaab nahi badalta.

## Release se pehle test

- [ ] Alag commission wale item ka order: lines dikhein aur unka total `commission` ke barabar ho.
- [ ] Bina alag commission wala order: screen pehle jaisi rahe.
- [ ] Purana order kholne par app crash na ho (`commissionLines` nahi hoga).
- [ ] Commission rates screen par sirf dekhne ka option ho.
