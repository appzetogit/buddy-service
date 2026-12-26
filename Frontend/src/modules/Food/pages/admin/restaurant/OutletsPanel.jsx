import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Building2, Plus } from "lucide-react"
import { adminAPI } from "@food/api"

const rowsOf = (res) => res?.data?.data?.restaurants || res?.data?.restaurants || []

/** Edit page: this restaurant's outlets (or its main restaurant, if it is an outlet) with Edit / Add outlet. */
export default function OutletsPanel({ restaurant }) {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const rootId = restaurant?.parentRestaurantId ? String(restaurant.parentRestaurantId) : restaurant?._id ? String(restaurant._id) : ""

  useEffect(() => {
    if (!rootId) return
    let alive = true
    adminAPI.getRestaurants({ brandId: rootId, limit: 50 }).then((res) => alive && setRows(rowsOf(res))).catch(() => {})
    return () => { alive = false }
  }, [rootId])

  if (!restaurant) return null
  const others = rows.filter((r) => String(r._id) !== String(restaurant._id))
  const planned = restaurant.plannedOutlets || []
  return (
    <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-900">
            {restaurant.parentRestaurantId ? "This is an outlet" : others.length ? `Outlets (${others.length})` : "Outlets"}
          </h2>
        </div>
        <button onClick={() => navigate(`/admin/food/restaurants/add-outlet/${rootId}`)} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700">
          <Plus className="h-3.5 w-3.5" /> Add outlet
        </button>
      </div>
      {others.length === 0 && planned.length === 0 && <p className="mt-2 text-xs text-slate-500">No other outlets. Orders, menu and timings are managed per outlet; the owner logs in once for all of them.</p>}
      {others.length > 0 && (
        <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100">
          {others.map((r) => (
            <div key={r._id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900">{r.restaurantName} {!r.parentRestaurantId && <span className="ml-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700">Main</span>}</p>
                <p className="text-[11px] text-slate-500 capitalize">{r.status}{r.isAcceptingOrders === false ? " · not accepting orders" : ""}</p>
              </div>
              <button onClick={() => navigate(`/admin/food/restaurants/edit/${r._id}`)} className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50">Edit</button>
            </div>
          ))}
        </div>
      )}
      {planned.length > 0 && (
        <p className="mt-3 text-xs text-slate-600">Outlets the owner listed while onboarding (created when this restaurant is approved): {planned.map((p) => p.restaurantName).join(", ")}</p>
      )}
    </section>
  )
}
