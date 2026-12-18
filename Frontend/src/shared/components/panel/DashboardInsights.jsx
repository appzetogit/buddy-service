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

// `seller`: that page already has today-less totals, its own revenue chart and its own recent-orders table.
export default function DashboardInsights({ stats, extraPanels = null, seller = false }) {
  if (!stats) return null
  const { today, yesterday, week, previousWeek, month, allTime, customers, payments } = stats
  const icon = (Icon) => <Icon className="h-5 w-5" />
  const completion = month.orders ? Math.round((month.delivered / month.orders) * 100) : 0

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 lg:grid-cols-4">
        {seller ? (
          <>
            <StatCard title="Earning today" value={rupees(today.earning)} helper={`Yesterday ${rupees(yesterday.earning)}`} icon={icon(IndianRupee)} accent="text-emerald-600" />
            <StatCard title="Orders today" value={today.orders} helper={`Yesterday ${yesterday.orders}`} icon={icon(ShoppingBag)} accent="text-blue-600" />
          </>
        ) : (
          <>
            <StatCard title="Earning yesterday" value={rupees(yesterday.earning)} helper={`${yesterday.orders} orders`} icon={icon(IndianRupee)} accent="text-emerald-600" />
            <StatCard title="Orders, 30 days" value={month.orders} helper={`${allTime.orders} orders so far`} icon={icon(ShoppingBag)} accent="text-blue-600" />
          </>
        )}
        <StatCard title="Earning, 7 days" value={rupees(week.earning)} helper="vs previous 7 days" {...change(week.earning, previousWeek.earning)} icon={icon(CalendarDays)} accent="text-purple-600" />
        <StatCard title="Orders, 7 days" value={week.orders} helper="vs previous 7 days" {...change(week.orders, previousWeek.orders)} icon={icon(ShoppingBag)} accent="text-cyan-600" />
        <StatCard title="Earning, 30 days" value={rupees(month.earning)} helper={`${month.delivered} delivered`} icon={icon(Banknote)} accent="text-emerald-600" />
        {seller ? (
          <>
            <StatCard title="Orders, 30 days" value={month.orders} helper={`${allTime.orders} orders so far`} icon={icon(ShoppingBag)} accent="text-amber-600" />
            <StatCard title="Delivered today" value={today.delivered} helper={`${today.active} in progress`} icon={icon(CheckCircle)} accent="text-purple-600" />
          </>
        ) : (
          <>
            <StatCard title="Total earning" value={rupees(allTime.earning)} helper={`${allTime.delivered} delivered so far`} icon={icon(IndianRupee)} accent="text-amber-600" />
            <StatCard title="Avg per order" value={rupees(month.averageEarning)} helper="Your earning, 30 days" icon={icon(CreditCard)} accent="text-purple-600" />
          </>
        )}
        <StatCard title="Commission" value={rupees(month.commission)} helper="Last 30 days" icon={icon(Percent)} accent="text-orange-600" />
        <StatCard title="Completion rate" value={`${completion}%`} helper={`${month.delivered} of ${month.orders} orders`} icon={icon(CheckCircle)} accent="text-emerald-600" />
        <StatCard title="Cancelled" value={month.cancelled} helper="Last 30 days" icon={icon(XCircle)} accent="text-red-600" />
        <StatCard title="Customers" value={customers.total} helper="Last 30 days" icon={icon(Users)} accent="text-blue-600" />
        <StatCard title="Repeat customers" value={customers.repeat} helper="Ordered more than once" icon={icon(Repeat)} accent="text-teal-600" />
      </div>

      <div className={seller ? "grid gap-4" : "grid gap-4 xl:grid-cols-2"}>
        {seller ? null : (
          <Panel title="Earning trend" subtitle="Last 14 days, delivered orders">
            <Chart data={stats.series} dataKey="earning" x="label" name="Earning" format={rupees} />
          </Panel>
        )}
        <Panel title="Orders per day" subtitle="Last 14 days">
          <Chart data={stats.series} dataKey="orders" x="label" name="Orders" bars />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Busy hours" subtitle="Orders by time of day, last 30 days" className="lg:col-span-2">
          <Chart data={stats.hours} dataKey="orders" x="hour" name="Orders" bars labelFormat={hourLabel} />
        </Panel>
        <Panel title="Order breakdown" subtitle="Last 30 days">
          <Rows rows={[["Delivered", month.delivered], ["In progress", month.active], ["Cancelled", month.cancelled], ["Cash orders", payments.cash], ["Online orders", payments.online]]} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Top selling items" subtitle="Quantity delivered, last 30 days">
          {stats.topItems.length ? <Rows rows={stats.topItems.map((i) => [i.name, `${i.qty} sold`])} /> : <Empty>No delivered items yet</Empty>}
        </Panel>
        {extraPanels}
      </div>

      {seller ? null : (
      <Panel title="Recent orders" subtitle="Latest 8">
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
        ) : <Empty>No orders yet</Empty>}
      </Panel>
      )}
    </div>
  )
}
