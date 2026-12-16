import assert from "node:assert/strict"
import { prepEta } from "./orderLiveConfig.js"

const due = { prepDueAt: "2026-12-16T10:00:00Z" }
const at = (time) => prepEta(due, new Date(`2026-12-16T${time}Z`))
assert.deepEqual(at("09:50:00"), { text: "10:00 min left", late: false, urgent: false })
assert.equal(at("09:54:59").urgent, false)
assert.deepEqual(at("09:55:00"), { text: "05:00 min left", late: false, urgent: true })
assert.deepEqual(at("10:01:05"), { text: "Late by 01:05", late: true, urgent: true })
assert.equal(prepEta({}), null)
console.log("prepEta tests ok")
