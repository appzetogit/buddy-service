# Flutter (driver app): onboarding me sheher (zone) chunna

Ye sirf **driver app** ke liye hai. User app me kuch nahi badla.

## Kya badla

Food, Marketplace aur Taxi ke zone alag-alag hain. Driver ko 3 zone **nahi** chunne. Driver **ek sheher** chunta hai, server teeno zone khud laga deta hai.

| Driver ne chuna | Food | Marketplace | Taxi |
|---|---|---|---|
| Kashipur | Kashipur | Kashipur | Uttarakhand |
| Indore | Indore | Indore | Indore |
| Khandwa | Khandwa | nahi hai | Indore |
| Uttarakhand (Taxi only) | nahi hai | nahi hai | Uttarakhand |

Ye table sirf example hai. List hamesha API se lein: admin naya zone banayega to wo bina app update ke list me aa jayega.

Jis driver ka sheher list me nahi hai, wo **register nahi kar sakta**.

## 1. Sheher ki list lana

`GET /api/v1/driver/onboarding/cities` (`Authorization: Bearer <token>`, wahi token jo baaki onboarding calls me jaata hai)

```json
{
  "success": true,
  "message": "Cities",
  "data": {
    "cities": [
      { "id": "indore", "name": "Indore", "label": "Indore", "services": ["food", "quickCommerce", "taxi"] },
      { "id": "khandwa", "name": "Khandwa", "label": "Khandwa", "services": ["food", "taxi"] },
      { "id": "uttarakhand", "name": "Uttarakhand", "label": "Uttarakhand (Taxi only)", "services": ["taxi"] }
    ]
  }
}
```

- Dropdown me `label` dikhayein, server ko `id` bhejein.
- `services` = us sheher me kaunsi service chalti hai.

## 2. "About you" (basics) screen

**City ka text field hatakar zaroori (required) dropdown** lagayein:

1. API wale sheher, usi order me.
2. Sabse neeche ek option app khud jode: **"My city is not in this list"**.

Driver "My city is not in this list" chune to ye message dikhayein aur aage na badhne dein:

> Service is not available in your city yet, so you cannot register now.

Driver ki chuni hui kuch services us sheher me hain aur kuch nahi, to note dikhayein par aage badhne dein. Example:

> Marketplace is not available in Khandwa yet.

## 3. Save karna

`PATCH /api/v1/driver/onboarding/basics`

```json
{ "name": "Raju Kumar", "email": "", "gender": "male", "state": "Uttarakhand", "cityId": "kashipur" }
```

- `cityId` bhejein, **`city` ab na bhejein**. Sheher ka naam server khud bharta hai.
- Baaki fields jaise aaj jaate hain waise hi.

Error (status 400) me server ka `message` waisa hi dikhayein:

| Kab | Message |
|---|---|
| Sheher me service nahi | `Service is not available in your city yet. We work in: Indore, Kashipur, Khandwa, Uttarakhand (Taxi only)` |
| Chuni hui koi bhi service wahan nahi | `Marketplace is not available in Khandwa yet` |

`POST /api/v1/driver/onboarding/complete` bhi yahi 2 error de sakta hai (jaise driver ne sheher chunne ke baad service badal di). Message dikhakar driver ko basics screen par le jayein.

## 4. Driver wapas aaye to

`GET /api/v1/driver/onboarding` me ab `data.basics.cityId` aata hai. Isse dropdown pehle se select karein. `""` aaye to "Select your city" dikhayein.

## Jo app abhi live hai

Wo chalta rahega, `city` text hi bhejega:

| Driver ne likha | Kya hoga |
|---|---|
| `kashipur`, `Kashipur, Uttarakhand` | Pehchan liya, zone lag gaya |
| `Delhi`, ya galat spelling jaise `indoor` | Naye driver ko upar wala pehla error |
| Khaali chhoda | Aage badhega, par admin me Zone "Not set" dikhega |

Isliye dropdown wala update jaldi release karein.

## Jo nahi badla

Order aur ride ka offer driver ki **live location** se hi milta hai, is sheher se nahi.

## Release se pehle test

- [ ] Dropdown me API wale sheher aa rahe hain.
- [ ] Kashipur chunkar onboarding poori karein: admin ke Join Request me Zone **Kashipur** aur "Taxi: Uttarakhand" dikhe.
- [ ] "My city is not in this list" par message aaye aur driver aage na badhe.
- [ ] Sirf Marketplace + Khandwa chunne par server ka error dikhe.
- [ ] Basics ke baad app band karke kholein: sheher selected rahe.
