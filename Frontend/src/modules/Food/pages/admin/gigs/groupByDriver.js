/** The server only stores booked / cancelled: a booked hour that is over reads as completed. */
export const bookingState = (booking, now = Date.now()) =>
  booking.status !== "booked" ? "cancelled" : Date.parse(booking.endAt) < now ? "completed" : "booked"

/** One entry per rider, keeping the list's order, with totals over their bookings. */
export const groupByDriver = (bookings = [], now = Date.now()) => {
  const groups = new Map()
  for (const b of bookings) {
    const key = String(b.partnerId)
    let g = groups.get(key)
    if (!g) {
      g = { key, name: b.partnerName, phone: b.partnerPhone, bookings: [], orders: 0, earned: 0, booked: 0, completed: 0, cancelled: 0, rates: [], services: [], from: b.date, to: b.date }
      groups.set(key, g)
    }
    g.bookings.push(b)
    g.orders += Number(b.ordersCount || 0)
    g.earned += Number(b.extraEarned || 0)
    g[bookingState(b, now)] += 1
    if (b.extraPerOrder != null) g.rates = [...new Set([...g.rates, Number(b.extraPerOrder)])].sort((x, y) => x - y)
    g.services = [...new Set([...g.services, ...(b.services || [])])]
    if (b.date < g.from) g.from = b.date
    if (b.date > g.to) g.to = b.date
  }
  return [...groups.values()]
}
