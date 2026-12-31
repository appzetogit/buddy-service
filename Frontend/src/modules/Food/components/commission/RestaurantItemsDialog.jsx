import { useCallback, useEffect, useMemo, useState } from "react"
import { Loader2, Search } from "lucide-react"
import { toast } from "sonner"
import { adminAPI } from "@food/api"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@food/components/ui/dialog"
import { useRowSelection } from "@/shared/components/admin/BulkDeleteBar"
import SetCommissionForm from "./SetCommissionForm"
import CommissionBadge from "./CommissionBadge"
import { rateText } from "./CommissionLines"

/** All dishes and add-ons of one restaurant: tick any number and set their commission. */
export default function RestaurantItemsDialog({ restaurantId, onClose, onSaved }) {
  const [data, setData] = useState(null)
  const [search, setSearch] = useState("")
  const [show, setShow] = useState("all")

  const load = useCallback(async () => {
    try {
      setData((await adminAPI.getItemCommissions(restaurantId))?.data?.data)
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load the menu")
      onClose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId])
  useEffect(() => { load() }, [load])

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (data?.items || []).filter((i) =>
      (!q || i.name.toLowerCase().includes(q) || i.categoryName.toLowerCase().includes(q)) &&
      (show === "all" || (show === "own" ? i.commission.own : i.kind === show)))
  }, [data, search, show])
  const { selected, setMany, clear } = useRowSelection(`${search}|${show}`)
  const ids = rows.map((r) => String(r._id))
  const allTicked = ids.length > 0 && ids.every((id) => selected.has(id))

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] w-full flex-col gap-4 bg-white p-6 sm:max-w-3xl">
        <DialogHeader className="pr-12">
          <DialogTitle>Item commission: {data?.restaurantName || "…"}</DialogTitle>
        </DialogHeader>
        {!data ? (
          <div className="flex justify-center py-16"><Loader2 className="h-7 w-7 animate-spin text-blue-600" /></div>
        ) : (
          <>
            <p className="pr-12 text-sm text-slate-600">
              {data.active
                ? <>Restaurant commission: <b>{rateText(data.defaultCommission)}{data.defaultCommission.type === "amount" ? " per order" : ""}</b>. Items marked "Restaurant" use it.</>
                : <b className="text-amber-700">This restaurant's commission is switched off or not set. While it is switched off, item commissions are not taken either.</b>}
            </p>
            <div className="flex flex-wrap gap-3">
              <div className="relative min-w-[200px] flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search item or category" aria-label="Search item or category" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm" />
              </div>
              <select value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="all">All items</option>
                <option value="food">Dishes only</option>
                <option value="addon">Add-ons only</option>
                <option value="own">With own commission</option>
              </select>
            </div>
            <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="w-10 p-3"><input type="checkbox" aria-label="Select all shown" checked={allTicked} onChange={(e) => setMany(ids, e.target.checked)} /></th>
                    <th className="p-3">Item</th><th className="p-3">Price</th><th className="p-3">Commission</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r._id} className="border-t border-slate-100">
                      <td className="p-3"><input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(String(r._id))} onChange={(e) => setMany([r._id], e.target.checked)} /></td>
                      <td className="p-3"><span className="font-medium text-slate-900">{r.name}</span><span className="block text-xs text-slate-500">{r.categoryName}</span></td>
                      <td className="p-3">₹{r.price}</td>
                      <td className="p-3"><CommissionBadge commission={r.commission} /></td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={4} className="p-8 text-center text-slate-500">No items found</td></tr>}
                </tbody>
              </table>
            </div>
            <SetCommissionForm itemIds={[...selected]} onSaved={async () => { clear(); await load(); onSaved() }} />
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
