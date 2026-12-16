import assert from "node:assert/strict"
import { isHandledStatus, isHandledOrder, markOrderHandled, isRingingPush } from "./restaurantRing.js"

assert.equal(isHandledStatus({ orderStatus: "created", myPickupStatus: "pending" }), false)
assert.equal(isHandledStatus({ orderStatus: "confirmed", myPickupStatus: "accepted" }), false)
for (const s of ["preparing", "ready_for_pickup", "picked_up", "delivered", "cancelled_by_user", "rejected_by_restaurant"]) {
  assert.equal(isHandledStatus({ orderStatus: s }), true, s)
}
assert.equal(isHandledOrder({ orderId: "a1" }), false)
markOrderHandled({ orderMongoId: "m1", orderId: "FOD-1" })
assert.equal(isHandledOrder({ _id: "m1" }), true)
assert.equal(isHandledOrder({ orderId: "FOD-1" }), true)
assert.equal(isRingingPush({ data: { type: "new_order" } }), true)
assert.equal(isRingingPush({ data: { type: "order_status_update" } }), false)
assert.equal(isRingingPush({ data: { type: "pickup_otp" } }), false)
assert.equal(isRingingPush({}), false)
console.log("restaurantRing tests ok")
