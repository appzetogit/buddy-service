import { useCallback, useEffect, useState } from "react"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import {
  Banknote, CalendarDays, CheckCircle, CreditCard, IndianRupee, Percent, Repeat, ShoppingBag, Users, XCircle,
} from "lucide-react"
import StatCard from "@shared/components/admin/StatCard"

// The detailed half of the Restaurant and Seller dashboards. `stats` comes from backend dashboardStats.js.
const rupees = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`
const statusText = (s) => String(s || "").replace(/_/g, " ")
const hourLabel = (h) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`

// "+20%" against the earlier period; nothing to compare with -> no badge (never an invented number)
export const change = (now, before) => {
  if (!before) return {}
  const pct = Math.round(((now - before) / before) * 100)
  return { trend: `${pct >= 0 ? "+" : ""}${pct}%`, trendDirection: pct >= 0 ? "up" : "down" }
}

export function Panel({ title, subtitle, children, className = "" }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-[#e3ece0] bg-white p-4 sm:p-5 ${className}`}>
      <h3 className="text-base font-bold text-gray-900">{title}</h3>
      {subtitle ? <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  )
}

const Empty = ({ children }) => <p className="py-6 text-center text-sm text-gray-500">{children}</p>
const tooltipStyle = { border: "1px solid #e3ece0", borderRadius: 12, fontSize: 12 }
const axis = { axisLine: false, tickLine: false, tick: { fill: "#6b7280", fontSize: 11 } }

function Chart({ data, dataKey, x, name, format, bars, labelFormat }) {
  const Root = bars ? BarChart : AreaChart
  return (
    <div className="h-52 sm:h-64">
      <ResponsiveContainer width="100%" height="100%">
        <Root data={data} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef3ec" />
          <XAxis dataKey={x} tickFormatter={labelFormat} {...axis} />
          <YAxis allowDecimals={false} tickFormatter={format} {...axis} />
          <Tooltip contentStyle={tooltipStyle} labelFormatter={labelFormat} formatter={(v) => [format ? format(v) : v, name]} />
          {bars ? (
            <Bar dataKey={dataKey} fill="#16a34a" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          ) : (
            <Area type="monotone" dataKey={dataKey} stroke="#16a34a" strokeWidth={2} fill="#16a34a" fillOpacity={0.12} isAnimationActive={false} />
          )}
        </Root>
      </ResponsiveContainer>
    </div>
  )
}

function Rows({ rows }) {
  return (
    <ul className="divide-y divide-[#eef3ec]">
      {rows.map(([label, value]) => (
        <li key={label} className="flex items-center justify-between gap-3 py-2 text-sm">
          <span className="min-w-0 truncate text-gray-600">{label}</span>
          <span className="shrink-0 font-bold text-gray-900">{value}</span>
        </li>
      ))}
    </ul>
  )
}

const PERIODS = [["today", "Today"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["custom", "Date range"]]

// Filter + data of one dashboard. `fetcher(params)` must resolve to the stats object; refreshes every minute.
export function useDashboardStats(fetcher) {
  const [filter, setFilter] = useState({ period: "month", from: "", to: "" })
  const [stats, setStats] = useState(null)
  const [busy, setBusy] = useState(true)
  const [failed, setFailed] = useState(false)
  // a date range is only asked for once both ends are picked
  const ready = filter.period !== "custom" || Boolean(filter.from && filter.to)
  const key = JSON.stringify(filter.period === "custom" ? filter : { period: filter.period })

  const load = useCallback(async (isStale) => {
    try {
      const data = await fetcher(JSON.parse(key))
      if (!isStale()) { setStats(data || null); setFailed(!data) }
    } catch {
      if (!isStale()) setFailed(true)
    } finally {
      if (!isStale()) setBusy(false)
    }
  }, [key])

  useEffect(() => {
    if (!ready) return undefined
    let stale = false
    const isStale = () => stale
    setBusy(true)
    load(isStale)
    const timer = window.setInterval(() => load(isStale), 60000)
    return () => { stale = true; window.clearInterval(timer) }
  }, [load, ready])

  return { stats, busy, failed, filter, setFilter }
}

function FilterBar({ filter, setFilter, busy, failed, rangeLabel }) {
  const date = (key, label) => (
    <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-500">
      {label}
      <input type="date" value={filter[key]} onChange={(e) => setFilter((f) => ({ ...f, [key]: e.target.value }))} className="border px-2 py-1.5 text-sm text-gray-900" />
    </label>
  )
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#e3ece0] bg-white p-2.5">
      <div className="flex flex-wrap gap-1">
        {PERIODS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter.period === value}
            onClick={() => setFilter((f) => ({ ...f, period: value }))}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${filter.period === value ? "bg-green-600 text-white" : "text-gray-600 hover:bg-green-50"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {filter.period === "custom" ? (
        <div className="flex flex-wrap gap-2">{date("from", "From")}{date("to", "To")}</div>
      ) : null}
      <p className="ml-auto text-xs font-semibold text-gray-500" role="status">
        {failed ? "Could not load, try again" : busy ? "Loading…" : filter.period === "custom" && !(filter.from && filter.to) ? "Pick both dates" : rangeLabel}
      </p>
    </div>
  )
}

// `seller`: that page shows its own revenue chart and recent-orders table.
export default function DashboardInsights({ stats, busy, failed, filter, setFilter, extraPanels = null, seller = false }) {
  const bar = <FilterBar filter={filter} setFilter={setFilter} busy={busy} failed={failed} rangeLabel={stats?.range?.label} />
  if (!stats) return bar
  const { period, previous, allTime, customers, payments } = stats
  const icon = (Icon) => <Icon className="h-5 w-5" />
  const completion = period.orders ? Math.round((period.delivered / period.orders) * 100) : 0

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {bar}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 lg:grid-cols-4">
        <StatCard title="Earning" value={rupees(period.earning)} helper="vs period before" {...change(period.earning, previous.earning)} icon={icon(IndianRupee)} accent="text-emerald-600" />
        <StatCard title="Orders" value={period.orders} helper="vs period before" {...change(period.orders, previous.orders)} icon={icon(ShoppingBag)} accent="text-blue-600" />
        <StatCard title="Delivered" value={period.delivered} helper={`${period.active} in progress`} icon={icon(CheckCircle)} accent="text-teal-600" />
        <StatCard title="Avg per order" value={rupees(period.averageEarning)} helper="Your earning" icon={icon(CreditCard)} accent="text-purple-600" />
        <StatCard title="Commission" value={rupees(period.commission)} helper="On delivered orders" icon={icon(Percent)} accent="text-orange-600" />
        <StatCard title="Completion rate" value={`${completion}%`} helper={`${period.delivered} of ${period.orders} orders`} icon={icon(CheckCircle)} accent="text-emerald-600" />
        <StatCard title="Cancelled" value={period.cancelled} helper="In this period" icon={icon(XCircle)} accent="text-red-600" />
        <StatCard title="Customers" value={customers.total} helper="In this period" icon={icon(Users)} accent="text-blue-600" />
        <StatCard title="Repeat customers" value={customers.repeat} helper="Ordered more than once" icon={icon(Repeat)} accent="text-cyan-600" />
        <StatCard title="Cash orders" value={payments.cash} helper={`${payments.online} paid online`} icon={icon(Banknote)} accent="text-amber-600" />
        <StatCard title="Total earning" value={rupees(allTime.earning)} helper="All time" icon={icon(IndianRupee)} accent="text-amber-600" />
        <StatCard title="Total orders" value={allTime.orders} helper={`${allTime.delivered} delivered, all time`} icon={icon(CalendarDays)} accent="text-purple-600" />
      </div>

      <div className={seller ? "grid gap-4" : "grid gap-4 xl:grid-cols-2"}>
        {seller ? null : (
          <Panel title="Earning trend" subtitle="Delivered orders">
            <Chart data={stats.series} dataKey="earning" x="label" name="Earning" format={rupees} />
          </Panel>
        )}
        <Panel title="Orders trend" subtitle={stats.range.label}>
          <Chart data={stats.series} dataKey="orders" x="label" name="Orders" bars />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Busy hours" subtitle="Orders by time of day" className="lg:col-span-2">
          <Chart data={stats.hours} dataKey="orders" x="hour" name="Orders" bars labelFormat={hourLabel} />
        </Panel>
        <Panel title="Order breakdown" subtitle={stats.range.label}>
          <Rows rows={[["Delivered", period.delivered], ["In progress", period.active], ["Cancelled", period.cancelled], ["Cash orders", payments.cash], ["Online orders", payments.online]]} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Top selling items" subtitle="Quantity delivered">
          {stats.topItems.length ? <Rows rows={stats.topItems.map((i) => [i.name, `${i.qty} sold`])} /> : <Empty>No delivered items yet</Empty>}
        </Panel>
        {extraPanels}
      </div>

      {seller ? null : (
      <Panel title="Recent orders" subtitle="Latest 8 in this period">
        {stats.recent.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr>{["Order", "Items", "Date", "Status", "Your earning"].map((h) => <th key={h} className="px-2 py-2 text-left">{h}</th>)}</tr>
              </thead>
              <tbody>
                {stats.recent.map((o) => (
                  <tr key={o.id} className="border-t border-[#eef3ec]">
                    <td className="px-2 py-2.5 font-semibold whitespace-nowrap">{o.id}</td>
                    <td className="max-w-[260px] truncate px-2 py-2.5 text-gray-600" title={o.items}>{o.items || "—"}</td>
                    <td className="px-2 py-2.5 whitespace-nowrap text-gray-600">{new Date(o.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td>
                    <td className="px-2 py-2.5 capitalize whitespace-nowrap">{statusText(o.status)}</td>
                    <td className="px-2 py-2.5 font-bold whitespace-nowrap">{o.earning == null ? "—" : rupees(o.earning)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No orders in this period</Empty>}
      </Panel>
      )}
    </div>
  )
}
