# Images ko tez aur smooth load karna — Flutter guide

Server side par images ab chhote size me bhi milti hain. Flutter app me **sirf URL ke peeche `?w=` lagana hai** aur image widget thoda sahi set karna hai. Kuch toota nahi: bina `?w=` ke URL waise hi poori image deta hai.

## 1. Server ne kya kiya (app me kuch karna nahi)
- Har nayi image (admin / restaurant / seller / bulk Excel se upload) apne aap **WebP** me compress hoti hai aur uski **chhoti copies** (400px aur 800px chaudi) bhi ban jaati hain. Naya item add karne par kuch alag nahi karna.
- Purani saari images ki copies bhi ban chuki hain.
- Images ko browser/app **30 din cache** kar sakta hai (`immutable`): ek baar download hone ke baad dobara network par nahi jaati.
- Example: ek 441 KB ki dish image `?w=400` par ~29 KB ki aati hai.

## 1.5 Image kahan se aati hai — Flutter ko kya URL dena hai

**Naya upload kabhi Cloudinary par nahi jaata.** Admin / restaurant / seller / bulk Excel se jo bhi image daalte ho, wo hamare server par save hoti hai aur API me URL aisa aata hai: `https://sooperbuddy.in/uploads/food/items/<id>.webp`. Flutter ko **alag koi image URL ya alag API nahi chahiye**: API jo image field deti hai (image / images[] / mainImage / galleryImages / logo / banner ka URL), wahi URL lo aur dikhate waqt peeche `?w=` jodo.

Sirf **purana data** abhi bhi Cloudinary par hai (lagbhag 500 images: zyadatar Marketplace ke purane products aur categories, thode Food categories / restaurants). Unke URL `https://res.cloudinary.com/...` se shuru hote hain. Unhe Flutter ko waise hi dikhana hai (koi `?w=` nahi); wo pehle jaise chalenge. Jab admin us item ki image dobara upload karega, to wo hamare server par aa jaayegi aur `?w=` ka fayda milega.

| Screen / jagah | API ka field (jo URL aaye) | Dikhane ka URL |
|---|---|---|
| Food home dish / restaurant card, list, search result | item image, restaurant image | `url?w=400` |
| Category icon (Food / Marketplace), cart row, order item | category image, item image | `url?w=400` |
| Marketplace product grid / card | product `mainImage` / variant `images[0]` | `url?w=400` |
| Home banner, restaurant cover, dining banner | banner / cover image | `url?w=800` |
| Product / dish detail ki badi image, gallery | `images[]` / `galleryImages[]` | `url?w=800` |
| Zoom / full screen | same URL | bina `?w=` (original) |
| Taxi vehicle icon, taxi banner | vehicle / banner image | `url?w=400` (chhota icon) / `?w=800` (banner) |

Agar URL `res.cloudinary.com` ka ho to upar ki table ke bajay URL waise hi use karo.

## 2. `?w=` kaise lagana hai
Sirf apni images par (`https://sooperbuddy.in/uploads/...`):

| Kahan dikhana hai | URL |
|---|---|
| List / card / thumbnail / category icon / cart row (chhoti, ~150 dp tak) | `...webp?w=400` |
| Banner, restaurant cover, detail page ki badi image | `...webp?w=800` |
| Full screen / zoom | koi `?w=` nahi (original) |

- `?w=600` aur `?w=800` dono 800px wali copy dete hain; `?w=400` 400px wali. Dusre number (jaise 1200) par original aati hai.
- Agar kisi image ki copy nahi bani (bahut chhoti image, GIF/PNG ya purani non-WebP file), to server **apne aap original bhej deta hai**. Is wajah se `?w=` lagane se image kabhi toot nahi sakti.
- **Database wala URL mat badlo.** Sirf dikhate waqt peeche `?w=400` jodo. Agar URL me pehle se `?` hai to na jodo.
- Cloudinary wale URL (`res.cloudinary.com`, purane Marketplace products/categories): wahi pehle jaisa chalega; chaho to `/upload/` ke baad `f_auto,q_auto,w_400,c_limit/` jodo (`c_limit` badi nahi karta).

```dart
/// Apni server ki image ko list/card ke liye chhota karke deta hai.
String thumb(String? url, {int width = 400}) {
  if (url == null || url.isEmpty) return '';
  final isOwn = url.contains('/uploads/') && !url.contains('res.cloudinary.com');
  if (!isOwn || url.contains('?')) return url;
  return '$url?w=$width';
}
```

## 3. Widget me kya karna hai
- `cached_network_image` use karo (agar already hai to wahi): 
  ```dart
  CachedNetworkImage(
    imageUrl: thumb(item.image),            // list/card ke liye ?w=400
    memCacheWidth: 400,                     // phone ki memory me bhi chhota decode
    fadeInDuration: const Duration(milliseconds: 150),
    placeholder: (_, __) => Container(color: const Color(0xFFE5E7EB)),   // grey box, layout nahi hilta
    errorWidget: (_, __, ___) => const Icon(Icons.image_not_supported_outlined),
    fit: BoxFit.cover,
  )
  ```
- Lambi lists me `ListView.builder` / `GridView.builder` (lazy) use karo, `ListView(children: [...])` me saari images ek saath load hoti hain.
- Image ki width/height (ya `AspectRatio`) pehle se tay rakho, taaki load hone par screen kood na kare.
- Pehli screen ki 2–3 images (home banner) ko `precacheImage(CachedNetworkImageProvider(thumb(url, width: 800)), context)` se pehle hi load karwa sakte ho.
- Ek hi image ko list me `?w=400` aur detail me `?w=800` se alag dikhana theek hai; dono alag cache hoti hain.

## 4. Kya check karna hai
- Home / category / restaurant list / marketplace grid / taxi vehicle list kholo: images turant grey box → fade ke saath aani chahiye, scroll smooth.
- Network profiler me ek card image ~20–40 KB honi chahiye (pehle 100–450 KB thi).
- Agar koi image na dikhe to URL browser me kholo: `...webp?w=400` aur bina `?w=` dono khulne chahiye.

## 5. Web (React) me kya ho chuka
Customer pages ki images me `loading="lazy"` + `decoding="async"` laga diya gaya hai, aur Cloudinary ke liye `preconnect`. Food ka `OptimizedImage` pehle se `?w=` maangta tha, ab server use sach me chhota karke deta hai.

---

## 7. Caching, refresh aur pagination (Flutter side)

**Pagination (sab list me zaroori):**
- Food restaurants list, Food items/menu, QC products, categories — kabhi bhi "sab ek saath" mat mangwao. `page` + `limit` use karo (limit 15–30), list ke end par agla page (infinite scroll).
- QC products API: `limit` max 100 (default 50), `page` bhejo tabhi pagination milta hai.
- Food menu bhi pages me aata hai (15/page). Admin API (`/food/admin/...`) customer app me kabhi call mat karo (401 dega).

**Cache (web jaisa):**
- Same GET dobara na bhejo: in-flight request share karo (same URL par 2 call ho to ek hi chalao).
- Memory cache TTL: products 2 min, categories/home 3–5 min, cart 5 sec, profile 30 sec.
- Images: `cached_network_image` (disk cache) — URL same rahe to dobara download nahi hoti.

**Update par auto refresh:**
- App background se wapas aaye (`WidgetsBindingObserver.didChangeAppLifecycleState` → `resumed`) aur 60 sec se zyada background me tha → memory cache clear karke home/list dobara fetch karo.
- Har list par pull-to-refresh (`RefreshIndicator`) → cache bypass karke fresh fetch.
- Cart/checkout/order screen par hamesha fresh data lo (cache mat use karo).
