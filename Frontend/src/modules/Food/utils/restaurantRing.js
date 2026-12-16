/**
 * When the restaurant's new-order ring must be silent.
 * Several screens mount the notification hook at once, so "handled" is shared by all of them.
 */
export const ALERT_CLEAR_EVENT = "restaurant:alert_clear"

const handled = new Set()

export const orderKeys = (order = {}) =>
  [order.orderMongoId, order.order_mongo_id, order._id, order.orderId, order.order_id, order.id]
    .filter(Boolean)
    .map(String)

// 'confirmed' / 'accepted' are left out: a brand new order can carry them.
const HANDLED = /preparing|ready|picked_up|reached_drop|out_for|delivered|completed|cancel|reject/

export const isHandledStatus = (order = {}) =>
  [order.myPickupStatus, order.orderStatus || order.status].some((s) =>
    HANDLED.test(String(s || "").toLowerCase()),
  )

export const isHandledOrder = (order) => orderKeys(order).some((k) => handled.has(k))

export const markOrderHandled = (order) => orderKeys(order).forEach((k) => handled.add(k))

/** Push types that are a new order (or booking). Everything else must not play the ring. */
export const isRingingPush = (payload = {}) =>
  ["new_order", "order_resent_to_restaurant", "dining_booking"].includes(
    String(payload?.data?.type || payload?.type || "").toLowerCase(),
  )
