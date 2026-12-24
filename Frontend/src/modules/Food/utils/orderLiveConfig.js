export const ORDER_FILTER_TABS = [
  { id: "new", label: "New Orders" },
  { id: "all", label: "All" },
  { id: "preparing", label: "Preparing" },
  { id: "ready", label: "Ready" },
  { id: "out-for-delivery", label: "Out for delivery" },
  { id: "completed", label: "Completed" },
  { id: "scheduled", label: "Scheduled" },
  { id: "cancelled", label: "Cancelled" },
]

export const ALL_ORDERS_STATUS_PRIORITY = {
  created: 0,
  pending: 0,
  confirmed: 1,
  preparing: 2,
  ready: 3,
  ready_for_pickup: 3,
  out_for_delivery: 4,
  picked_up: 4,
  scheduled: 5,
  delivered: 6,
  completed: 6,
  cancelled: 7,
}

export const getAllOrdersTimestamp = (order) =>
  order?.cancelledAt ||
  order?.deliveredAt ||
  order?.updatedAt ||
  order?.createdAt ||
  new Date().toISOString()

export const transformOrderForList = (order) => ({
  orderId: order.orderId || order._id,
  mongoId: order._id,
  status: order.status || "pending",
  customerName: order.userId?.name || order.customerName || "Customer",
  fulfillment: order.fulfillment || "delivery",
  type: order.fulfillment === "pickup" ? "Customer Self Pickup" : "Home Delivery",
  tableOrToken: null,
  timePlaced: new Date(getAllOrdersTimestamp(order)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }),
  eta: null,
  items: order.items || [],
  amount: order.pricing?.total || order.total || 0,
  itemsSummary:
    order.items?.map((item) => `${item.quantity}x ${item.name}`).join(", ") || "No items",
  photoUrl: order.items?.[0]?.image || null,
  photoAlt: order.items?.[0]?.name || "Order",
  paymentMethod: order.paymentMethod || order.payment?.method || null,
  payment: order.payment || null,
  deliveryPartnerId: order.deliveryPartnerId || null,
  riderInfo: (() => {
    const p = order.dispatch?.deliveryPartnerId;
    return p && typeof p === "object" ? [p.name, p.phone].filter(Boolean).join(" · ") : "";
  })(),
  dispatchStatus: order.dispatch?.status || null,
  preparingTimestamp: order.tracking?.preparing?.timestamp
    ? new Date(order.tracking.preparing.timestamp)
    : new Date(order.createdAt || Date.now()),
  initialETA: order.estimatedDeliveryTime || 30,
  prepDueAt: order.prepDueAt || null,
  prepMinutes: order.prepMinutes ?? null,
  sortTimestamp: new Date(getAllOrdersTimestamp(order)).getTime(),
  scheduledAt: order.scheduledAt || null,
  restaurantNote: order.restaurantNote || null,
  pickupOtp: order.pickupOtp || "",
  pickupOtpVerified: Boolean(order.pickupOtpVerified),
})

/** Kitchen prep countdown from the server's due time: "12 min left" or, once past it, "Late by 4 min". */
export const prepEta = (order, nowMs = Date.now()) => {
  if (!order?.prepDueAt) return null
  const diff = new Date(order.prepDueAt).getTime() - new Date(nowMs).getTime()
  if (Number.isNaN(diff)) return null
  const secs = Math.ceil(Math.abs(diff) / 1000)
  const clock = `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`
  // urgent = the card turns red: last 5 minutes, and after the time is over
  return { text: diff > 0 ? `${clock} min left` : `Late by ${clock}`, late: diff <= 0, urgent: diff <= 5 * 60000 }
}
