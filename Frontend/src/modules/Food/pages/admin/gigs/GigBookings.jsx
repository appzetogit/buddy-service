import { Fragment, useEffect, useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { adminAPI } from "@food/api"
import { toast } from "sonner"
import { bookingState, groupByDriver } from "./groupByDriver"

const SERVICE_LABEL = { food: "Food", quickCommerce: "Marketplace", taxi: "Taxi" }
const fmt12 = (m) => {
  const h = Math.floor(m / 60) % 24
  const mm = String(m % 60).padStart(2, "0")
  return `${h % 12 || 12}${mm === "00" ? "" : `:${mm}`} ${h < 12 ? "AM" : "PM"}`
}
const STATE_STYLE = {
  booked: ["Booked", "bg-emerald-50 text-emerald-700"],
  completed: ["Completed", "bg-blue-50 text-blue-700"],
  cancelled: ["Cancelled", "bg-red-50 text-red-700"],
}
const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
/** Today's date in India, as the bookings store it (YYYY-MM-DD). */
const istToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
const shiftDay = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const dayLabel = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", weekday: "short", timeZone: "UTC" })
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`
const errorOf = (e, fallback) => e?.response?.data?.message || e?.message || fallback

export default function GigBookings() {
  const [filters, setFilters] = useState(() => ({ date: istToday(), service: "", status: "booked" }))
  const [days, setDays] = useState(null)
  const [data, setData] = useState({ bookings: [], total: 0 })
  const [earn, setEarn] = useState(null)
  const [loading, setLoading] = useState(true)
  const [openDriver, setOpenDriver] = useState("")

  // Grouping by driver needs every booking, and the API sends at most 200 at a time.
  const fetchAllBookings = async (params) => {
    const bookings = []
    for (let page = 1; ; page += 1) {
      const res = await adminAPI.getGigBookings({ ...params, page, limit: 200 })
      const chunk = res?.data?.data || { bookings: [], total: 0 }
      bookings.push(...chunk.bookings)
      if (!chunk.bookings.length || bookings.length >= chunk.total) return { bookings, total: chunk.total }
    }
  }

  const load = async () => {
    try {
      setLoading(true)
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v))
      const [b, e] = await Promise.all([fetchAllBookings(params), adminAPI.getGigEarnings({
        ...(filters.date ? { from: filters.date, to: filters.date } : {}),
        ...(filters.service ? { service: filters.service } : {}),
      })])
      setData(b)
      setEarn(e?.data?.data || null)
    } catch (err) {
      toast.error(errorOf(err, "Failed to load gig bookings"))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters])

  // Counts of every date follow the service and status filters, not the picked date.
  useEffect(() => {
    let alive = true
    const params = Object.fromEntries(Object.entries({ service: filters.service, status: filters.status }).filter(([, v]) => v))
    adminAPI.getGigBookingDates(params)
      .then((res) => alive && setDays(res.data.data))
      .catch((err) => alive && toast.error(errorOf(err, "Failed to load the date counts")))
    return () => { alive = false }
  }, [filters.service, filters.status])

  const today = days?.today || istToday()
  const named = [[today, "Today"], [shiftDay(today, 1), "Tomorrow"], [shiftDay(today, -1), "Yesterday"]]
  const dateCards = days ? [
    ...named.map(([date, label]) => ({ drivers: 0, bookings: 0, ...days.dates.find((d) => d.date === date), date, label: `${label}, ${dayLabel(date)}` })),
    ...days.dates.filter((d) => !named.some(([date]) => date === d.date)).map((d) => ({ ...d, label: dayLabel(d.date) })),
    { date: "", label: "All dates", bookings: days.dates.reduce((sum, d) => sum + d.bookings, 0) },
  ] : []

  const initials = (n) => (n || "?").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()
  const stat = (label, value, tone = "text-slate-900", sub) => (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-extrabold ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-400">{sub}</div>}
    </div>
  )
  const drivers = groupByDriver(data.bookings)
  const field = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"

  return (
    <div className="space-y-5 p-4 lg:p-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Gig Bookings & Payouts</h1>
        <p className="text-sm text-slate-500">Which rider booked which gig, and the extra earning paid on gig orders (deducted from platform earning).</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stat(`Gig extra paid${filters.date ? " (that day)" : ""}`, inr(earn?.totalPaid), "text-rose-600", "deducted from admin earning")}
        {stat("Gig orders", earn?.totalOrders ?? 0)}
        {(earn?.byService || []).map((s) => stat(SERVICE_LABEL[s.service] || s.service, inr(s.amount), "text-slate-900", `${s.orders} orders`))}
      </div>

      <div className="flex gap-3 overflow-x-auto p-0.5 pb-2">
        {dateCards.map((d) => (
          <button
            key={d.date || "all"}
            type="button"
            aria-pressed={filters.date === d.date}
            onClick={() => setFilters({ ...filters, date: d.date })}
            className={`shrink-0 rounded-lg border bg-white px-4 py-3 text-left shadow-sm ${filters.date === d.date ? "border-green-600 ring-1 ring-green-600" : "border-slate-200 hover:border-slate-400"}`}
          >
            <div className="whitespace-nowrap text-xs font-semibold text-slate-600">{d.label}</div>
            <div className="mt-1 whitespace-nowrap text-lg font-bold text-slate-900">{d.drivers == null ? plural(d.bookings, "booking") : plural(d.drivers, "driver")}</div>
            {d.drivers != null && <div className="whitespace-nowrap text-xs text-slate-600">{plural(d.bookings, "booking")}</div>}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <input type="date" value={filters.date} onChange={(e) => setFilters({ ...filters, date: e.target.value })} className={field} />
        <select value={filters.service} onChange={(e) => setFilters({ ...filters, service: e.target.value })} className={field}>
          <option value="">All services</option>
          {Object.entries(SERVICE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className={field}>
          <option value="">All status</option>
          <option value="booked">Booked</option>
          <option value="cancelled">Cancelled</option>
        </select>
        {filters.date && <button onClick={() => setFilters({ ...filters, date: "" })} className="text-sm font-semibold text-blue-600">Clear date</button>}
        <span className="ml-auto text-xs font-semibold text-slate-400">{drivers.length} drivers · {data.total} bookings</span>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-400">
            <tr>
              <th className="px-4 py-3">Date</th><th className="px-4 py-3">Rider</th><th className="px-4 py-3">Slot & time</th>
              <th className="px-4 py-3">Services</th><th className="px-4 py-3 text-right">Extra/order</th><th className="px-4 py-3 text-right">Orders</th><th className="px-4 py-3 text-right">Extra earned</th><th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={8} className="px-4 py-14 text-center text-slate-500">Loading...</td></tr>
            ) : data.bookings.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-14 text-center"><div className="text-base font-bold text-slate-700">{filters.date ? "No bookings on this date" : "No bookings yet"}</div><div className="text-xs text-slate-400">Bookings appear here as riders book gigs.</div></td></tr>
            ) : (
              drivers.map((d) => (
                <Fragment key={d.key}>
                <tr onClick={() => setOpenDriver(openDriver === d.key ? "" : d.key)} className="cursor-pointer hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-800">{d.from === d.to ? d.from : `${d.from} to ${d.to}`}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">{initials(d.name)}</span>
                      <div><div className="font-semibold text-slate-800">{d.name || "Driver removed"}</div><div className="text-xs text-slate-400">{d.phone}</div></div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <button type="button" aria-expanded={openDriver === d.key} className="flex items-center gap-1 font-semibold text-blue-600">
                      {openDriver === d.key ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      {d.bookings.length} slot{d.bookings.length === 1 ? "" : "s"}
                    </button>
                  </td>
                  <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{d.services.map((s) => <span key={s} className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{SERVICE_LABEL[s] || s}</span>)}</div></td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">{d.rates.length > 1 ? `${inr(d.rates[0])} – ${inr(d.rates[d.rates.length - 1])}` : d.rates.length ? inr(d.rates[0]) : ""}</td>
                  <td className="px-4 py-3 text-right font-semibold">{d.orders}</td>
                  <td className="px-4 py-3 text-right font-bold text-slate-900">{inr(d.earned)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-slate-500">{["booked", "completed", "cancelled"].filter((k) => d[k]).map((k) => `${d[k]} ${k}`).join(", ")}</td>
                </tr>
                {openDriver === d.key && d.bookings.map((b) => (
                <tr key={b._id} className="bg-slate-50/70">
                  <td className="whitespace-nowrap px-4 py-3 pl-8 text-slate-700">{b.date}</td>
                  <td className="px-4 py-3" />
                  <td className="px-4 py-3"><div className="font-semibold text-slate-800">{b.slotName}</div><div className="whitespace-nowrap text-xs text-slate-500">{fmt12(b.startMin)} - {fmt12(b.endMin)}</div></td>
                  <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{(b.services || []).map((s) => <span key={s} className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{SERVICE_LABEL[s] || s}</span>)}</div></td>
                  <td className="px-4 py-3 text-right">{inr(b.extraPerOrder)}</td>
                  <td className="px-4 py-3 text-right">{b.ordersCount}</td>
                  <td className="px-4 py-3 text-right font-bold text-slate-900">{inr(b.extraEarned)}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATE_STYLE[bookingState(b)][1]}`}>{STATE_STYLE[bookingState(b)][0]}</span></td>
                </tr>
                ))}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
