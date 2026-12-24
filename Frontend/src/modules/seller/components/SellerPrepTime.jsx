import { useState } from "react"
import { toast } from "sonner"
import { sellerApi } from "../services/sellerApi"

export const SELLER_PREP_EXTENDED_EVENT = "seller-prep-extended"
const MAX_EXTRA = 60

/** "Need more time?" for an order the shop accepted and has not marked ready (counterpart of the restaurant one). */
export default function SellerPrepTime({ order, className = "" }) {
  const [busy, setBusy] = useState(false)
  const total = Number(order?.prepExtraMinutes) || 0
  const left = MAX_EXTRA - total

  const add = async (event, minutes) => {
    event.stopPropagation()
    if (busy) return
    setBusy(true)
    try {
      const res = await sellerApi.extendPrepTime(order.id, minutes)
      const r = res?.data?.result || res?.data?.data || {}
      toast.success(`${minutes} more minutes added`)
      window.dispatchEvent(new CustomEvent(SELLER_PREP_EXTENDED_EVENT, { detail: { orderId: order.id, total: r.totalExtraMinutes ?? total + minutes } }))
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not add time")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`} onClick={(e) => e.stopPropagation()}>
      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">More time</span>
      {[5, 10, 15].map((m) => (
        <button
          key={m}
          type="button"
          disabled={busy || m > left}
          onClick={(e) => add(e, m)}
          aria-label={`Add ${m} minutes to preparation time`}
          className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 hover:bg-amber-100 disabled:opacity-40"
        >
          +{m}m
        </button>
      ))}
      {total > 0 ? <span className="text-[10px] font-bold text-amber-700">+{total} min added</span> : null}
    </div>
  )
}
