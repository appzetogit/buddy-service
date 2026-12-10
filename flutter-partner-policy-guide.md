# Partner policy on onboarding (Restaurant + Seller) — Flutter guide

The admin writes a policy (Admin → Pages & Social Media → **Partner Policy (Onboarding)**), separately for
**restaurant** and **seller**. On the **last step of onboarding** the partner must read it and tick the
checkbox before the registration can be submitted. If the admin switches the policy off, there is no extra step.

## 1. Get the policy (no login needed, but send the partner token if you have it)
`GET /api/v1/partner-policy/{audience}` — `audience` = `restaurant` or `seller`

```json
{ "success": true, "data": { "active": true, "version": 3, "title": "SooperBuddy – Vendor & Partner Terms of Service",
  "content": "plain text with \n line breaks", "checkboxText": "I have read and accepted …", "buttonText": "ACCEPT & GO LIVE" } }
```
`{ "active": false }` → skip the step and submit as before (send nothing extra).

`content` is **plain text**, not HTML: show it in a scrollable `Text` with line breaks kept.

## 2. Screen behaviour (same as web)
- Show after the last form step, **before** calling submit.
- Checkbox stays disabled until the partner has **scrolled to the end** of the text (short text that needs no scroll counts as read).
- Button disabled until the checkbox is ticked. Use `buttonText` / `checkboxText` from the API.

## 3. Send acceptance with the submit request
Add two fields to the request you already send:

| App | Request | Extra fields |
|---|---|---|
| Restaurant | `POST /food/restaurant/onboarding/submit` (multipart) | `policyAccepted=true`, `policyVersion=<version>` |
| Seller | `PUT/POST` seller profile update with `submitForApproval=true` (same call as today) | `policyAccepted=true`, `policyVersion=<version>` |

`policyVersion` must be the `version` you just fetched.

## 4. Errors
If the policy is active and the fields are missing, `false`, or the version is old (admin edited the text meanwhile),
the API returns **422** with message `Please read and accept the partner terms before submitting`.
Re-fetch the policy, show it again, and resubmit.

## 5. What the server stores
`partnerPolicyAcceptance: { version, acceptedAt }` on the restaurant / seller record. Resubmitting after a rejection asks for acceptance again.
