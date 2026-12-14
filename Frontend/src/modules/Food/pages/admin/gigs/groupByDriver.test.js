// Run: node Frontend/src/modules/Food/pages/admin/gigs/groupByDriver.test.js
import assert from "node:assert/strict"
import { bookingState, groupByDriver } from "./groupByDriver.js"

const rows = groupByDriver([
  { partnerId: "a", date: "2026-12-15", ordersCount: 1, extraEarned: 5, status: "booked", services: ["food"] },
  { partnerId: "b", date: "2026-12-14", status: "cancelled" },
  { partnerId: "a", date: "2026-11-25", ordersCount: 2, extraEarned: 7, status: "cancelled", services: ["food", "taxi"] },
])
assert.equal(rows.length, 2)
const [a] = rows
assert.deepEqual([a.bookings.length, a.orders, a.earned, a.booked, a.from, a.to], [2, 3, 12, 1, "2026-11-25", "2026-12-15"])
assert.deepEqual(a.services, ["food", "taxi"])
const now = Date.parse("2026-12-14T12:00:00Z")
const past = { partnerId: "c", date: "2026-11-25", status: "booked", endAt: "2026-11-25T10:00:00Z", extraPerOrder: 7 }
const next = { partnerId: "c", date: "2026-12-15", status: "booked", endAt: "2026-12-15T10:00:00Z", extraPerOrder: 5 }
const [c] = groupByDriver([past, next], now)
assert.deepEqual([c.booked, c.completed, c.cancelled, c.rates], [1, 1, 0, [5, 7]])
assert.equal(bookingState({ status: "cancelled", endAt: past.endAt }, now), "cancelled")
console.log("groupByDriver: ok")
