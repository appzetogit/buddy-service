import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { ChevronDown, Store } from "lucide-react"
import { restaurantAPI } from "@food/api"
import { setAuthData } from "@food/utils/auth"

const unwrap = (res) => res?.data?.data?.outlets || res?.data?.outlets || []

/** Owner with several outlets: pick "All outlets" (orders of every outlet) or work inside one outlet. */
export default function OutletSwitcher({ inSidebar = false }) {
  const navigate = useNavigate()
  const [outlets, setOutlets] = useState([])
  const [open, setOpen] = useState(false)
  const viewAll = localStorage.getItem("restaurant_view_all_outlets") === "1"

  useEffect(() => {
    let alive = true
    restaurantAPI.getOutlets().then((res) => {
      if (!alive) return
      const list = unwrap(res)
      setOutlets(list)
      localStorage.setItem("restaurant_outlet_count", String(list.length || 1))
      // First time with several outlets: start on the combined view.
      if (list.length > 1 && localStorage.getItem("restaurant_view_all_outlets") === null) {
        localStorage.setItem("restaurant_view_all_outlets", "1")
        window.location.reload()
      }
    }).catch(() => {})
    return () => { alive = false }
  }, [])

  if (outlets.length < 2) return null
  const active = outlets.find((o) => o.isActive)

  const pickAll = () => {
    localStorage.setItem("restaurant_view_all_outlets", "1")
    window.location.reload()
  }
  const pickOutlet = async (o) => {
    setOpen(false)
    localStorage.setItem("restaurant_view_all_outlets", "0")
    if (o.isActive) return window.location.reload()
    try {
      const res = await restaurantAPI.switchOutlet(o.id)
      const d = res?.data?.data || res?.data || {}
      setAuthData("restaurant", d.accessToken, d.user, d.refreshToken)
      window.dispatchEvent(new Event("restaurantAuthChanged"))
      window.location.reload()
    } catch { /* stay on the current outlet */ }
  }

  return (
    <div className={inSidebar ? "relative w-full" : "relative mr-1"}>
      <button type="button" onClick={() => setOpen((v) => !v)} className={`flex ${inSidebar ? "w-full justify-between" : "max-w-[150px]"} items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-700`}>
        <Store className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{viewAll ? "All outlets" : active?.name || "Outlet"}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
      </button>
      {open && (
        <div className={`absolute z-[120] mt-2 w-64 ${inSidebar ? "left-0" : "right-0"} rounded-2xl border border-gray-200 bg-white p-1.5 shadow-xl`}>
          <button type="button" onClick={pickAll} className={`w-full rounded-xl px-3 py-2 text-left text-sm font-bold ${viewAll ? "bg-indigo-50 text-indigo-700" : "text-gray-800 hover:bg-gray-50"}`}>
            All outlets <span className="block text-[11px] font-medium text-gray-500">Orders of every outlet together</span>
          </button>
          {outlets.map((o) => (
            <button key={o.id} type="button" disabled={o.status !== "approved"} onClick={() => pickOutlet(o)} className={`disabled:opacity-60 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm ${!viewAll && o.isActive ? "bg-indigo-50 font-bold text-indigo-700" : "text-gray-800 hover:bg-gray-50"}`}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${o.status !== "approved" ? "bg-amber-400" : o.isAcceptingOrders ? "bg-green-500" : "bg-gray-400"}`} />
              <span className="min-w-0 flex-1 truncate">{o.name}</span>
              {o.status !== "approved" && <span className="text-[10px] text-amber-600">{o.status === "rejected" ? "rejected" : "pending"}</span>}
            </button>
          ))}
          <button type="button" onClick={() => { setOpen(false); navigate("/food/restaurant/manage-outlets") }} className="mt-1 w-full rounded-xl border-t border-gray-100 px-3 py-2 text-left text-xs font-bold text-gray-600 hover:bg-gray-50">
            Manage outlets
          </button>
        </div>
      )}
    </div>
  )
}
