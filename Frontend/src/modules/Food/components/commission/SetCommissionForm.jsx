import { useState } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { adminAPI } from "@food/api"

/** Sets one commission on the given dishes / add-ons, or puts them back on the restaurant's commission. */
export default function SetCommissionForm({ itemIds, initial, onSaved }) {
  const [type, setType] = useState(initial?.type || "percentage")
  const [value, setValue] = useState(initial ? String(initial.value) : "")
  const [saving, setSaving] = useState(false)
  const count = itemIds.length

  const save = async (commission) => {
    try {
      setSaving(true)
      const res = await adminAPI.setItemCommissions(itemIds, commission)
      toast.success(res?.data?.message || "Commission saved")
      await onSaved()
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to save commission")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); save({ type, value: value === "" ? null : Number(value) }) }}
      className="flex flex-wrap items-end gap-3"
    >
      <label className="text-xs font-medium text-slate-600">
        Commission type
        <select value={type} onChange={(e) => setType(e.target.value)} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value="percentage">Percentage (%)</option>
          <option value="amount">Fixed amount (₹ per piece)</option>
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">
        {type === "amount" ? "₹ per piece" : "Percent"}
        <input
          type="number" required min="0" max={type === "percentage" ? 100 : undefined} step="0.01"
          value={value} onChange={(e) => setValue(e.target.value)}
          className="mt-1 block w-28 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        />
      </label>
      <button type="submit" disabled={saving || !count} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
        {saving && <Loader2 className="h-4 w-4 animate-spin" />}
        Set on {count} item{count === 1 ? "" : "s"}
      </button>
      <button type="button" disabled={saving || !count} onClick={() => save(null)} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
        Use restaurant commission
      </button>
    </form>
  )
}
