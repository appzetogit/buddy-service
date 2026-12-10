// Mirror of Backend/src/modules/food/shared/timeSlot.js (IST). A dish can be shown all day but ordered
// instantly only inside its window (months + weekdays + daily time); outside it, only scheduled.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata", weekday: "short", month: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
})

const istParts = (date) => {
  const p = Object.fromEntries(parts.formatToParts(date).map((x) => [x.type, x.value]))
  return { day: WEEKDAYS.indexOf(p.weekday), month: Number(p.month), clock: `${p.hour}:${p.minute}` }
}

export const hasTimeSlot = (item) =>
  Boolean(item?.availableFrom && item?.availableTo) || Boolean(item?.availableDays?.length) || Boolean(item?.availableMonths?.length)

export const isInTimeSlot = (item, date = new Date()) => {
  if (!hasTimeSlot(item)) return true
  const { availableFrom: from, availableTo: to, availableDays: days, availableMonths: months } = item
  const { day, month, clock } = istParts(date)
  if (months?.length && !months.includes(month)) return false
  const hasWindow = Boolean(from && to)
  const slotDay = hasWindow && from > to && clock < to ? (day + 6) % 7 : day
  if (days?.length && !days.includes(slotDay)) return false
  if (!hasWindow) return true
  return from < to ? clock >= from && clock < to : clock >= from || clock < to
}

const to12h = (c) => {
  const [h, m] = String(c).split(":").map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
}

/** "8:00 AM - 10:00 AM · Mon, Tue · Jan, Feb" ('' when unrestricted). */
export const slotText = (item) => [
  item?.availableFrom && item?.availableTo ? `${to12h(item.availableFrom)} - ${to12h(item.availableTo)}` : "",
  item?.availableDays?.length ? item.availableDays.map((d) => WEEKDAYS[d]).join(", ") : "",
  item?.availableMonths?.length ? item.availableMonths.map((m) => MONTHS[m - 1]).join(", ") : "",
].filter(Boolean).join(" · ")
