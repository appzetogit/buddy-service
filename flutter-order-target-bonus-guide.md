# Flutter (driver app): order target bonus

Admin target banata hai, jaise "7 order par ₹80". Driver order deliver karta hai, target poora hote hi bonus **apne aap** pocket me aata hai. Driver ko kuch chunna, apply ya claim **nahi** karna.

## Flow

1. App khulte hi driver ko aaj ka target aur progress dikhta hai.
2. Har delivery par ginti badhti hai. Kaunsi service ginni hai (Food / Marketplace / Taxi) ye admin tay karta hai.
3. Step poora hote hi 5 second ke andar bonus pocket me, aur push notification aata hai.
4. Raat 12 baje (India time) ginti 0 se shuru hoti hai aur bonus dobara kama sakte hain. Admin roz ki jagah hafta (Monday se) ya "poore offer me ek baar" bhi chun sakta hai.

## Amount ka matlab (zaroor samjhein)

Admin ne 3 offers banaye: 7 order ₹80, 15 order ₹170, 24 order ₹280. Ye ek hi **ladder** ke 3 step hain, aur amount us step tak ka **total** hai:

| Order | Abhi mila (`bonusAmount`) | Ab tak total (`targetAmount`) |
|---|---|---|
| 7 | ₹80 | ₹80 |
| 15 | ₹90 aur | ₹170 |
| 24 | ₹110 aur | ₹280 |

Driver ko ₹530 nahi, **₹280** milte hain. App me teeno amounts ko jodkar na dikhayein.

Admin kisi offer ko "Pay in addition to other offers" kare to wo alag ladder me aata hai aur poora amount alag se milta hai.

## API

`GET /api/v1/food/delivery/earning-addons/active` (`Authorization: Bearer <token>`). URL pehle wala hi hai, response me `ladders` naya hai.

```json
{
  "success": true,
  "data": {
    "ladders": [
      {
        "key": "daily|food+quickCommerce+taxi",
        "period": "daily",
        "services": ["food", "quickCommerce", "taxi"],
        "periodStart": "2027-01-04T18:30:00.000Z",
        "periodEnd": "2027-01-05T18:30:00.000Z",
        "currentOrders": 9,
        "earnedAmount": 80,
        "maxAmount": 280,
        "nextStep": { "targetOrders": 15, "remainingOrders": 6, "bonusAmount": 90 },
        "steps": [
          { "id": "...", "title": "Complete 7 Orders", "targetOrders": 7, "targetAmount": 80,
            "bonusAmount": 80, "currentOrders": 9, "remainingOrders": 0, "status": "credited" },
          { "id": "...", "title": "Complete 15 order", "targetOrders": 15, "targetAmount": 170,
            "bonusAmount": 90, "currentOrders": 9, "remainingOrders": 6, "status": "in_progress" },
          { "id": "...", "title": "Complete 24 Order", "targetOrders": 24, "targetAmount": 280,
            "bonusAmount": 110, "currentOrders": 9, "remainingOrders": 15, "status": "in_progress" }
        ]
      }
    ],
    "offers": [],
    "activeOffer": {}
  }
}
```

(`nextStep`, `offers` aur `activeOffer` me bhi step wale saare fields aate hain, yahan chhota karke likha hai.)

| Field | Matlab |
|---|---|
| `ladders` | Khaali ho to card na dikhaiye. Ek se zyada ho to har ek ka alag card |
| `period` | `daily`, `weekly`, `once` |
| `currentOrders` | Is period me kitne deliver hue |
| `earnedAmount` | Is period me itna bonus pocket me aa chuka |
| `maxAmount` | Saare step poore karne par total |
| `nextStep` | Agla step. `null` matlab sab poore |
| `steps[].status` | `in_progress`, `completed` (poora hua, paisa aa raha hai), `credited` (pocket me aa gaya) |
| `periodEnd` | Is waqt ginti dobara 0 hogi. Timer isi se |

`offers` (saare steps ki seedhi list) aur `activeOffer` (sirf ek) purani app ke liye hain. **Nayi screen `ladders` se banaiye.** Sirf `activeOffer` dikhane par driver ko 3 me se 1 hi target dikhega.

## Kahan dikhana hai

**1. Home screen: chhota card**

> 🎯 Aaj ka target: **9 / 15** order
> 6 aur karo, **₹90** aur pao

`currentOrders`, `nextStep.targetOrders`, `nextStep.remainingOrders`, `nextStep.bonusAmount` se. `nextStep == null` ho to: "🎉 Aaj ke saare target poore! ₹280 mile".

**2. Tap karne par ya Pocket screen: poora card**

> **Aaj ka target** · ₹80 mile / ₹280
> ▓▓▓▓░░░░░░ 9 order · Food, Marketplace, Taxi
> ✅ 7 order · ₹80 · mil gaye
> 🔸 15 order · ₹170 · 6 aur
> ⚪ 24 order · ₹280 · 15 aur
> Raat 12 baje dobara shuru hoga

```dart
Widget stepTile(Map s) {
  final done = s['status'] != 'in_progress';
  return ListTile(
    leading: Icon(done ? Icons.check_circle : Icons.circle_outlined,
        color: done ? Colors.green : Colors.grey),
    title: Text('${s['targetOrders']} orders'),
    trailing: Text('₹${s['targetAmount']}'),
    subtitle: Text(done ? 'Added to pocket' : '${s['remainingOrders']} more to go'),
  );
}

// Progress bar
final goal = ladder['steps'].last['targetOrders'] as int;
final progress = (ladder['currentOrders'] / goal).clamp(0.0, 1.0);
```

Title `period` se banaiye: `daily` "Today's target", `weekly` "This week's target", `once` "Order target".

## Kab refresh karein

- Home aur Pocket khulte hi, aur pull to refresh par.
- Delivery / ride complete hone ke **5 second baad** (bonus 3 second baad process hota hai).
- App background se wapas aaye.
- `periodEnd` ka time nikal jaye.
- Push `type: incentive_credited` aane par. Data me `amount` aur `historyId` hai. Popup "🎉 Target complete! ₹90 added" dikhaiye, phir pocket aur target dono refresh kijiye.

Bonus pocket ki bonus history me "Order target bonus: ..." naam se aata hai.

## Dhyan rakhein

- Start date se pehle offer API me nahi aata. Abhi ke offers 1 January 2027 se hain, usse pehle `ladders` khaali aayega. Ye error nahi hai.
- Ginti app me khud na badhaiye, hamesha API wali dikhaiye.
- Cancel hua order nahi ginta. Do driver milkar kiya order dono ka ginta hai.
- API fail ho to card chhupa dijiye, home screen na rokiye.

## Test

1. Offer na ho: card na dikhe, app crash na ho.
2. Admin se aaj ka chhota offer banwaiye (1 order ₹1, 2 order ₹3).
3. 1 delivery: 5 second me push, pocket +₹1, pehla step ✅.
4. 2 delivery: pocket +₹2 **aur** (total ₹3), card "saare target poore".
5. App band-chalu karein: amount dobara na jude.
6. Raat 12 ke baad: ginti 0, steps phir khaali.
7. "Pay in addition" wala offer: alag card dikhe.
