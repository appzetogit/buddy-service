import { useEffect, useState } from "react"
import { restaurantAPI } from "@food/api"
import { rateText } from "./CommissionLines"

/** Restaurant panel: the commission it pays, and the items that have their own. */
export default function MyCommission() {
  const [data, setData] = useState(null)
  useEffect(() => {
    restaurantAPI.getCommission().then((res) => setData(res?.data?.data || null)).catch(() => {})
  }, [])
  if (!data) return null
  const own = data.items.filter((i) => i.commission.own)
  return (
    <section className="mx-auto mb-6 max-w-5xl rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-base font-bold text-slate-900">Your commission rates</h2>
      <p className="mt-1 text-sm text-slate-600">
        {own.length ? "All other items" : "All items"}: <b>{rateText(data.defaultCommission)}{data.defaultCommission.type === "amount" ? " per order" : ""}</b>
      </p>
      {own.length > 0 && (
        <ul className="mt-3 max-h-72 divide-y divide-slate-100 overflow-auto">
          {own.map((i) => (
            <li key={i._id} className="flex justify-between gap-3 py-2 text-sm">
              <span className="text-slate-800">{i.name}{i.kind === "addon" ? " (add-on)" : ""}</span>
              <b className="shrink-0 text-slate-900">{rateText(i.commission)}{i.commission.type === "amount" ? " per piece" : ""}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
