import { useState } from "react"
import { toast } from "sonner"
import { sellerApi } from "../services/sellerApi"
import { kotHtml } from "@food/utils/kotHtml"

// Paper size belongs to the printer on this counter, so it is remembered per device.
const KEY = "seller_kot_width"
const getKotWidth = () => (localStorage.getItem(KEY) === "58" ? 58 : 80)

/** Loads the ticket and opens the print dialog through a hidden frame (same as the restaurant KOT). */
async function printKot(orderRef) {
  const res = await sellerApi.getOrderKot(orderRef, getKotWidth())
  const kot = res?.data?.result?.kot
  if (!kot) throw new Error("No KOT")
  const frame = document.createElement("iframe")
  frame.setAttribute("aria-hidden", "true")
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0"
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  doc.open()
  doc.write(kotHtml(kot))
  doc.close()
  frame.contentWindow.onafterprint = () => frame.remove()
  setTimeout(() => frame.remove(), 5 * 60 * 1000)
  frame.contentWindow.focus()
  frame.contentWindow.print()
}

export function SellerKotButton({ orderRef, className = "" }) {
  const [busy, setBusy] = useState(false)
  const [printed, setPrinted] = useState(false)
  const onClick = async (e) => {
    e.stopPropagation()
    if (busy) return
    setBusy(true)
    try {
      await printKot(orderRef)
      setPrinted(true)
      // the KOT makes the pickup OTP if it did not exist yet: let the orders page show it right away
      window.dispatchEvent(new Event("seller-orders-refresh"))
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not print the KOT")
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" onClick={onClick} disabled={busy || !orderRef} title="Print KOT (packing ticket)" className={className}>
      {busy ? "..." : printed ? "KOT ✓" : "KOT"}
    </button>
  )
}

export function SellerKotWidthSelect({ className = "" }) {
  const [width, setWidth] = useState(getKotWidth)
  return (
    <label className={`flex items-center gap-1.5 text-xs font-semibold text-slate-600 ${className}`}>
      KOT paper
      <select
        value={width}
        onChange={(e) => {
          localStorage.setItem(KEY, e.target.value)
          setWidth(Number(e.target.value))
        }}
        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
      >
        <option value={80}>80 mm</option>
        <option value={58}>58 mm</option>
      </select>
    </label>
  )
}
