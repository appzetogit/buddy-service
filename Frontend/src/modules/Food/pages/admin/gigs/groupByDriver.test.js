// Run: node Frontend/src/modules/Food/pages/admin/gigs/groupByDriver.test.js
import assert from "node:assert/strict"
import { groupByDriver } from "./groupByDriver.js"

const rows = groupByDriver([
  { partnerId: "a", date: "2026-12-15", ordersCount: 1, extraEarned: 5, status: "booked", services: ["food"] },
  { partnerId: "b", date: "2026-12-14", status: "cancelled" },
  { partnerId: "a", date: "2026-11-25", ordersCount: 2, extraEarned: 7, status: "cancelled", services: ["food", "taxi"] },
])
assert.equal(rows.length, 2)
const [a] = rows
assert.deepEqual([a.bookings.length, a.orders, a.earned, a.booked, a.from, a.to], [2, 3, 12, 1, "2026-11-25", "2026-12-15"])
assert.deepEqual(a.services, ["food", "taxi"])
console.log("groupByDriver: ok")
