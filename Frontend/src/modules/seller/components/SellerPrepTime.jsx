import { useState } from "react"
import { toast } from "sonner"
import { sellerApi } from "../services/sellerApi"

export const SELLER_PREP_EXTENDED_EVENT = "seller-prep-extended"
const MAX_EXTRA = 60
const STEP = 5

/** "Need more time?" − / + stepper for an order the shop accepted and has not marked ready. */
export default function SellerPrepTime({ order, className = "" }) {
  const [busy, setBusy] = useState(false)
  const total = Number(order?.prepExtraMinutes) || 0

  const change = async (event, minutes) => {
    event.stopPropagation()
    if (busy) return
    setBusy(true)
    try {
      const res = await sellerApi.extendPrepTime(order.id, minutes)
      const r = res?.data?.result || res?.data?.data || {}
      toast.success(minutes > 0 ? `${minutes} more minutes added` : `${-minutes} minutes taken back`)
      window.dispatchEvent(new CustomEvent(SELLER_PREP_EXTENDED_EVENT, { detail: { orderId: order.id, total: r.totalExtraMinutes ?? total + minutes } }))
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not change the time")
    } finally {
      setBusy(false)
    }
  }

  const btn = "flex h-6 w-6 items-center justify-center rounded-full border border-amber-300 bg-amber-50 text-sm font-black leading-none text-amber-700 hover:bg-amber-100 disabled:opacity-40"
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`} onClick={(e) => e.stopPropagation()}>
      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">More time</span>
      <button type="button" className={btn} disabled={busy || total < 1} onClick={(e) => change(e, -Math.min(STEP, total))} aria-label="Take 5 minutes back">−</button>
      <span className="min-w-[44px] text-center text-[10px] font-black text-amber-700">{total > 0 ? `+${total} min` : "0 min"}</span>
      <button type="button" className={btn} disabled={busy || total + STEP > MAX_EXTRA} onClick={(e) => change(e, STEP)} aria-label="Add 5 minutes">+</button>
    </div>
  )
}
