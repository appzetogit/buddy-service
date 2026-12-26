import { useEffect, useState } from "react"
import { Search, X } from "lucide-react"
import { adminAPI } from "@food/api"

const rowsOf = (res) => res?.data?.data?.restaurants || res?.data?.restaurants || []

/** Tag under a restaurant name: "N outlets" (click to filter) or "Outlet of X" (click to detach). */
export function OutletBadge({ r, onBrand }) {
  if (!r) return null
  if (r.outletCount > 0) {
    return (
      <button type="button" title={(r.outletNames || []).join(", ")} onClick={() => onBrand({ id: r._id, name: r.restaurantName || r.name })} className="mt-0.5 w-fit rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-200">
        {r.outletCount} outlet{r.outletCount > 1 ? "s" : ""}: {(r.outletNames || []).slice(0, 2).join(", ")}{r.outletCount > 2 ? ` +${r.outletCount - 2}` : ""}
      </button>
    )
  }
  if (r.parentRestaurantId) {
    return (
      <button type="button" onClick={() => onBrand({ id: r.parentRestaurantId, name: r.mainRestaurantName || "this owner" })} className="mt-0.5 w-fit rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700 hover:bg-sky-200">
        Outlet of {r.mainRestaurantName || "main restaurant"}
      </button>
    )
  }
  return null
}

export function Picker({ label, picked, onPick, multi }) {
  const [q, setQ] = useState("")
  const [list, setList] = useState([])
  useEffect(() => {
    const t = setTimeout(() => {
      adminAPI.getRestaurants({ status: "approved", limit: 20, search: q }).then((res) => setList(rowsOf(res))).catch(() => setList([]))
    }, 250)
    return () => clearTimeout(t)
  }, [q])
  const has = (id) => picked.some((p) => p._id === id)
  const toggle = (r) => onPick(multi ? (has(r._id) ? picked.filter((p) => p._id !== r._id) : [...picked, r]) : [r])
  return (
    <div className="mb-4">
      <p className="mb-1 text-sm font-bold text-slate-800">{label}</p>
      {picked.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {picked.map((p) => <span key={p._id} className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-bold text-indigo-700">{p.restaurantName}</span>)}
        </div>
      )}
      <div className="relative mb-1">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search restaurant / owner / phone" className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-sm" />
      </div>
      <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200">
        {list.map((r) => (
          <button key={r._id} type="button" onClick={() => toggle(r)} className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-slate-50 ${has(r._id) ? "bg-indigo-50" : ""}`}>
            <span className="truncate">{r.restaurantName} <span className="text-xs text-slate-400">{r.ownerName} · {r.ownerPhone}</span></span>
            {r.parentRestaurantId && <span className="text-[10px] text-sky-600">outlet</span>}
          </button>
        ))}
        {!list.length && <p className="px-3 py-2 text-xs text-slate-400">No restaurants</p>}
      </div>
    </div>
  )
}

/** Attach existing restaurants as outlets of one fixed main restaurant. */
export function AttachOutletModal({ main, onClose, onDone }) {
  const [outlets, setOutlets] = useState([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState("")
  if (!main) return null
  const save = async () => {
    setBusy(true); setMsg("")
    try {
      await adminAPI.groupOutlets(main.id, outlets.map((o) => o._id))
      setOutlets([]); onDone(); onClose()
    } catch (e) { setMsg(e?.response?.data?.message || "Could not attach") }
    finally { setBusy(false) }
  }
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900">Attach existing restaurants to {main.name}</h3>
          <button onClick={onClose}><X className="h-5 w-5 text-slate-500" /></button>
        </div>
        <p className="mb-4 text-xs text-slate-500">The selected restaurants become outlets of <b>{main.name}</b>. The owner logs in with {main.name}'s phone and sees all of them in one panel. Menu, orders, timings and commission of each outlet stay separate. An outlet's old phone login will open {main.name}'s panel. You can detach an outlet later from its Actions menu.</p>
        <Picker label="Restaurants to attach" picked={outlets} onPick={setOutlets} multi />
        {msg && <p className="mb-2 text-sm text-red-600">{msg}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium">Cancel</button>
          <button disabled={busy || !outlets.length} onClick={save} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">Attach</button>
        </div>
      </div>
    </div>
  )
}
