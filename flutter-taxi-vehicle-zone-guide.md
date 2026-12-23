# Flutter guide: taxi vehicle sirf chune hue zones me dikhana

Admin ab Set Price banate waqt **kai zones tick** kar sakta hai (Admin -> Taxi -> Pricing -> Set Price -> Create). Har tick kiye zone ki alag price row banti hai.
Jis vehicle ki kisi zone me price row nahi hai (aur "All Zones" wali global row bhi nahi), wo vehicle **us zone me offer nahi hona chahiye**.

Server ka rule (pehle se):
- Pickup point kis zone me hai, server `findZoneByPickup` se nikalta hai.
- Tariff API us zone ki rows + "All Zones" (bina zone) rows bhejti hai, **ek vehicle ke liye ek tariff**.
- Jis vehicle ki row nahi, uska tariff response me aata hi nahi.

## App me kya karna hai
1. Vehicle list (`GET /taxi/vehicle-types` ya jo catalog abhi use ho raha hai) **poore system ki saari gaadiyan** deti hai - ye zone ke hisaab se filter nahi hoti.
2. Customer ke **pickup location** ke saath tariff API bulao (wahi jo abhi fare nikalne ke liye use hoti hai, `lat`/`lng` ke saath). Response `results` me jo vehicle (`type_id`) hain, **sirf wahi dikhao**.
3. Jo vehicle catalog me hai par `results` me nahi, use list se **hata do** (ya "Not available in your area" ke saath disabled dikhao). Us par fare quote mat karo, kisi dusre vehicle ka rate mat lagao.
4. Pickup location badalte hi tariff dobara lao aur list refresh karo (zone badal sakta hai).
5. Agar pickup kisi zone me hi nahi hai to response me `zone: null` / khali tariffs aate hain - "Service not available here" dikhao (pehle jaisa).
6. Booking ke waqt `vehicleTypeId` wahi bhejo jo tariff list me tha.

## Test checklist
- Vehicle X sirf Zone A, B, C me tick kiya. Zone A ke pickup par X dikhe, Zone D / E ke pickup par na dikhe.
- "All Zones" tick wali price wala vehicle har zone me dikhe.
- Pickup ek zone se dusre zone me badlo: vehicle list turant badle.
- Jo vehicle chhup gaya uski booking kisi tarah (purani cached list se) na ho paye.

## Dhyan
Is feature me backend ya API ka koi naya field nahi aaya; ye sirf admin panel me rows banane ka naya tareeka hai. App ko wahi tariff response sahi se (vehicle filter karke) use karna hai.
