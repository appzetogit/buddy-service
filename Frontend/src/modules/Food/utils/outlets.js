// Multi-outlet helpers: one owner phone, several outlets, one panel.
const names = new Map()

/** Remember which outlet each order belongs to (from the orders list) so cards can show a tag. */
export function recordOrderOutlets(res) {
  const list = res?.data?.data?.orders || res?.data?.orders || []
  for (const o of list) {
    const name = o?.restaurantName || o?.restaurant?.restaurantName
    if (!name) continue
    if (o._id) names.set(String(o._id), name)
    if (o.orderId) names.set(String(o.orderId), name)
  }
}

export const isMultiOutlet = () => Number(localStorage.getItem("restaurant_outlet_count") || 1) > 1

export function outletNameFor(...keys) {
  if (!isMultiOutlet()) return ""
  for (const k of keys) {
    const n = k && names.get(String(k))
    if (n) return n
  }
  return ""
}
