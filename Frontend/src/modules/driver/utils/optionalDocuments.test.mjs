import assert from "node:assert/strict"
import { validateOnboardingStep } from "./onboardingValidation.js"

const kyc = (aadhaar, dl = { number: "", documentUrl: "" }) => ({ kyc: { aadhaar, pan: { number: "", documentUrl: "" }, drivingLicense: dl } })
assert.deepEqual(validateOnboardingStep(kyc({ number: "", documentUrl: "" }), "kyc"), {})
assert.ok(validateOnboardingStep(kyc({ number: "123", documentUrl: "" }), "kyc")["kyc.aadhaar.number"])
console.log("driver optional documents ok")
