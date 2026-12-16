import { useState } from "react"
import { toast } from "sonner"
import { restaurantAPI } from "@food/api"

/** "Need more time?" buttons for an order the kitchen is preparing. */
export default function PrepTimeExtend({ orderRef, className = "" }) {
  const [busy, setBusy] = useState(false)

  const add = async (event, minutes) => {
    event.stopPropagation() // the card behind opens the order
    if (busy) return
    setBusy(true)
    try {
      const res = await restaurantAPI.extendPrepTime(orderRef, minutes)
      toast.success(`${minutes} more minutes added`)
      // Order lists refetch on this, so the countdown moves even if the socket is down.
      window.dispatchEvent(new CustomEvent("restaurantOrderStatusUpdate", { detail: { prepOrderRef: orderRef, prepDueAt: res?.data?.data?.prepDueAt } }))
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not add time")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`flex items-center gap-1.5 ${className}`} onClick={(e) => e.stopPropagation()}>
      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">More time</span>
      {[5, 10, 15].map((minutes) => (
        <button
          key={minutes}
          type="button"
          disabled={busy}
          onClick={(e) => add(e, minutes)}
          aria-label={`Add ${minutes} minutes to preparation time`}
          className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 hover:bg-amber-100 disabled:opacity-50"
        >
          +{minutes}m
        </button>
      ))}
    </div>
  )
}
