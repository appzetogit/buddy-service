# Flutter: documents me PDF upload + seller UPI ID optional

Base URL: `https://sooperbuddy.in/api/v1`

Ab **documents** me image ya PDF dono chalte hain. PDF bhi image ki tarah isi server par save hota hai aur URL `.../uploads/....pdf` aata hai.

## Kahan PDF allowed hai

| Who | Documents (image + PDF) | Sirf image |
|---|---|---|
| Driver | Aadhaar (front/back), PAN, Driving licence, RC, PUC, permit, insurance | selfie, profile photo, UPI QR |
| Restaurant | PAN, GST, FSSAI | profile photo, menu images, cover |
| Seller | Shop licence, FSSAI, medical licence | shop photo, UPI QR |

Rule: PDF ki max size **10 MB**.

## App me kya badalna hai

1. Document fields par file picker lagaiye (jaise `file_picker`, extensions `jpg, jpeg, png, webp, heic, pdf`). Sirf `image_picker` se PDF select nahi hota. Camera option pehle jaisa rahe.
2. Multipart me sahi file name aur content type bhejiye (`application/pdf`, naam `.pdf` par khatam ho).
3. PDF ko `Image.network` se mat dikhaiye. URL `.pdf` par khatam ho to "PDF" tile dikhaiye aur tap par `url_launcher` / PDF viewer se kholiye. **Ye zaroori hai**, kyunki admin bhi PDF add kar sakta hai.
4. WebView (in-app web panel) use karte hain to check kijiye ki file chooser PDF select karne deta hai.

## APIs

### A. Pehle upload, phir URL bhejna (driver onboarding, verification checklist, restaurant profile edit)

- Image: `POST /uploads/image` (multipart `file`, optional `folder`)
- PDF: `POST /uploads/file` (same fields)

Response: `data.url`. Ye URL aage document field me bhejiye. **PDF ko `/uploads/image` par mat bhejiye, wo fail hoga.**

### B. Seedha multipart (fields wahi purane hain, ab PDF bhi le sakte hain)

| Screen | API | PDF fields |
|---|---|---|
| Driver register | `POST /food/delivery/register` | `aadharPhoto`, `panPhoto`, `drivingLicensePhoto` |
| Driver profile docs | `PATCH /food/delivery/profile` | wahi teen |
| Restaurant register / onboarding | `POST /food/restaurant/register`, `PUT /food/restaurant/onboarding/step/:step`, `POST /food/restaurant/onboarding/submit` | `panImage`, `gstImage`, `fssaiImage` |
| Seller onboarding / profile | `PUT /seller/profile` | `shopLicenseImage`, `fssaiImage`, `medicalLicenseImage` |

## Approval ke baad driver documents

`PATCH /food/delivery/profile` pehle document files ko chupchaap ignore karta tha (success aata tha par save nahi hota tha). Ab:

- Document missing ho, ya account hold par ho: save hota hai.
- Approved driver ke paas document pehle se ho: **400** `This document is already uploaded. Contact admin to change it.` Ye message user ko dikhaiye.

Approval ke baad pending documents ke liye: `PUT /food/delivery/verification/:key`, `PUT /food/restaurant/verification/:key`, `PUT /seller/verification/:key` with `{ "number": "...", "url": "<upload wala url>" }`.

## Seller UPI ID aur UPI QR

UPI ID aur UPI QR image dono ab **optional** hain. `*` aur required validation hata dijiye. User kuch likhe tabhi format check kijiye (`name@bank`).

## Test checklist

- [ ] Har role me ek document PDF se aur ek image se upload karke dekhiye.
- [ ] 10 MB se badi PDF par error message dikhe.
- [ ] Admin ka add kiya hua PDF app me khule.
- [ ] Seller onboarding UPI ID aur QR ke bina complete ho.
