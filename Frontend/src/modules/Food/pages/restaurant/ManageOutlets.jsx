import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { motion, AnimatePresence } from "framer-motion"
import { Info, Plus } from "lucide-react"
import { toast } from "sonner"
import { restaurantAPI } from "@food/api"
import { setAuthData } from "@food/utils/auth"
import RestaurantSubPageShell from "@food/components/restaurant/panel/RestaurantSubPageShell"
import { PanelSurface } from "@food/components/restaurant/panel/panelUi"
import { RESTAURANT_BASE } from "@food/utils/restaurantNavConfig"

export default function ManageOutlets() {
  const navigate = useNavigate()
  const [showToast, setShowToast] = useState(false)
  const [outlets, setOutlets] = useState([])
  const [name, setName] = useState("")
  const [copyFrom, setCopyFrom] = useState("")
  const [copyTo, setCopyTo] = useState("")
  const [busy, setBusy] = useState(false)

  const load = () => restaurantAPI.getOutlets().then((res) => {
    const list = res?.data?.data?.outlets || []
    setOutlets(list)
    localStorage.setItem("restaurant_outlet_count", String(list.length || 1))
  }).catch(() => {})
  useEffect(() => { load() }, [])

  const run = async (fn, okMsg) => {
    setBusy(true)
    try { await fn(); if (okMsg) toast.success(okMsg); await load() }
    catch (e) { toast.error(e?.response?.data?.message || "Something went wrong") }
    finally { setBusy(false) }
  }
  const switchTo = (o) => run(async () => {
    const res = await restaurantAPI.switchOutlet(o.id)
    const d = res?.data?.data || {}
    localStorage.setItem("restaurant_view_all_outlets", "0")
    setAuthData("restaurant", d.accessToken, d.user, d.refreshToken)
    window.dispatchEvent(new Event("restaurantAuthChanged"))
    window.location.reload()
  })

  const options = [
    { label: "Hours & status", route: `${RESTAURANT_BASE}/outlet-timings` },
    { label: "Contacts", route: `${RESTAURANT_BASE}/phone` },
    { label: "FSSAI Food License", route: `${RESTAURANT_BASE}/fssai` },
    { label: "Bank account details", route: `${RESTAURANT_BASE}/update-bank-details` },
    { label: "Profile picture", route: `${RESTAURANT_BASE}/outlet-info` },
    { label: "Name, address, location", route: `${RESTAURANT_BASE}/outlet-info` },
    { label: "Ratings, reviews", route: `${RESTAURANT_BASE}/ratings-reviews` },
    { label: "Delivery area changes", action: "toast" },
  ]

  const handleOptionClick = (option) => {
    if (option.action === "toast") {
      setShowToast(true)
      setTimeout(() => setShowToast(false), 5000)
      return
    }
    if (option.route) navigate(option.route)
  }

  return (
    <RestaurantSubPageShell
      title="Manage outlets"
      subtitle="Update outlet profile and compliance"
      backTo={`${RESTAURANT_BASE}/explore`}
    >
      <PanelSurface className="mb-4 overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-[var(--rt-border)] bg-[var(--rt-surface-muted)] px-4 py-3">
          <p className="text-sm font-bold text-gray-900">Your outlets ({outlets.length})</p>
          {outlets.length > 1 && (
            <div className="flex gap-2">
              <button disabled={busy} onClick={() => run(() => restaurantAPI.setAllOutletsAvailability(false), "All outlets closed")} className="rounded-lg border border-red-200 px-2 py-1 text-xs font-bold text-red-600">Close all</button>
              <button disabled={busy} onClick={() => run(() => restaurantAPI.setAllOutletsAvailability(true), "Outlets opened")} className="rounded-lg border border-green-200 px-2 py-1 text-xs font-bold text-green-700">Open all</button>
            </div>
          )}
        </div>
        <div className="divide-y divide-[var(--rt-border)]">
          {outlets.map((o) => (
            <div key={o.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-gray-900">{o.name} {o.isActive && <span className="ml-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] text-indigo-700">Working in this</span>}</p>
                <p className={`truncate text-[11px] ${o.status === "rejected" ? "text-red-600" : "text-gray-500"}`}>
                  {o.status === "rejected" ? `Rejected by admin${o.rejectionReason ? `: ${o.rejectionReason}` : ""}` : o.status !== "approved" ? "Waiting for admin approval" : o.address || "—"}
                </p>
              </div>
              {o.status !== "approved" && !o.isMain && <button disabled={busy} onClick={() => navigate(`${RESTAURANT_BASE}/edit-outlet/${o.id}`)} className="rounded-lg bg-indigo-600 px-2 py-1 text-xs font-bold text-white">{o.status === "rejected" ? "Fix & resubmit" : "Edit"}</button>}
              {o.status !== "approved" && !o.isMain && <button disabled={busy} onClick={() => { if (window.confirm(`Remove "${o.name}"?`)) run(() => restaurantAPI.removeOutlet(o.id), "Outlet removed") }} className="rounded-lg border border-red-200 px-2 py-1 text-xs font-bold text-red-600">Remove</button>}
              {!o.isActive && o.status === "approved" && <button disabled={busy} onClick={() => switchTo(o)} className="rounded-lg border border-gray-300 px-2 py-1 text-xs font-bold text-gray-800">Open</button>}
              <button
                disabled={busy || o.status !== "approved"}
                onClick={() => run(() => restaurantAPI.setOutletAvailability(o.id, !o.isAcceptingOrders))}
                className={`rounded-full px-3 py-1 text-xs font-bold disabled:opacity-40 ${o.isAcceptingOrders ? "bg-green-600 text-white" : "bg-gray-200 text-gray-700"}`}
              >
                {o.isAcceptingOrders ? "ON" : "OFF"}
              </button>
            </div>
          ))}
        </div>
        <div className="border-t border-[var(--rt-border)] px-4 py-3">
          <button onClick={() => navigate(`${RESTAURANT_BASE}/add-outlet`)} className="inline-flex items-center gap-1 rounded-lg bg-gray-900 px-4 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />Add outlet</button>
          <span className="ml-3 text-[11px] text-gray-500">Name, pictures and hours; the rest is copied from your restaurant.</span>
        </div>
        {outlets.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--rt-border)] px-4 py-3 text-xs">
            <span className="font-bold text-gray-700">Copy menu</span>
            <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1.5"><option value="">from…</option>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            <select value={copyTo} onChange={(e) => setCopyTo(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1.5"><option value="">to…</option>{outlets.filter((o) => o.id !== copyFrom).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            <button disabled={busy || !copyFrom || !copyTo} onClick={() => run(async () => { const r = await restaurantAPI.copyOutletMenu(copyFrom, copyTo); toast.success(`${r?.data?.data?.copied || 0} dishes copied`) })} className="rounded-lg bg-gray-900 px-3 py-1.5 font-bold text-white disabled:opacity-40">Copy</button>
          </div>
        )}
      </PanelSurface>

      <PanelSurface className="overflow-hidden p-0">
        <div className="border-b border-[var(--rt-border)] bg-[var(--rt-surface-muted)] px-4 py-3">
          <p className="text-sm font-bold text-gray-900">Settings of {outlets.find((o) => o.isActive)?.name || "this outlet"}</p>
        </div>
        <div className="divide-y divide-[var(--rt-border)]">
          {options.map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => handleOptionClick(option)}
              className="flex w-full items-center justify-between px-4 py-4 text-left transition hover:bg-gray-50"
            >
              <span className="text-sm font-medium text-gray-900">{option.label}</span>
              <Info className="h-4 w-4 text-gray-400" />
            </button>
          ))}
        </div>
      </PanelSurface>

      <AnimatePresence>
        {showToast && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="fixed bottom-24 left-4 right-4 z-50 mx-auto max-w-md rounded-2xl bg-gray-900 px-4 py-3 text-center text-sm text-white shadow-lg"
          >
            Contact support to request delivery area changes.
          </motion.div>
        )}
      </AnimatePresence>
    </RestaurantSubPageShell>
  )
}
