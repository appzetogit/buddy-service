import { useState } from "react"
import { toast } from "sonner"
import { restaurantAPI } from "@food/api"
import { kotHtml } from "@food/utils/kotHtml"

// Paper size is a property of the printer on this counter, so it is remembered per device.
const KEY = "restaurant_kot_width"
const getKotWidth = () => (localStorage.getItem(KEY) === "58" ? 58 : 80)

/** Loads the ticket and opens the browser's print dialog through a hidden frame (no pop-up blocker). */
async function printKot(orderRef) {
  const res = await restaurantAPI.getOrderKot(orderRef, getKotWidth())
  const kot = res?.data?.data?.kot
  if (!kot) throw new Error("No KOT")

  const frame = document.createElement("iframe")
  frame.setAttribute("aria-hidden", "true")
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0"
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  doc.open()
  doc.write(kotHtml(kot))
  doc.close()
  // cut the page to the ticket's length, so the roll does not feed a whole A4 sheet
  const style = doc.createElement("style")
  const heightMm = Math.ceil((doc.getElementById("kot").offsetHeight * 25.4) / 96) + 2
  style.textContent = `@page { size: ${kot.width}mm ${Math.max(heightMm, kot.width + 1)}mm; margin: 0; }`
  doc.head.appendChild(style)
  frame.contentWindow.onafterprint = () => frame.remove()
  setTimeout(() => frame.remove(), 5 * 60 * 1000)
  frame.contentWindow.focus()
  frame.contentWindow.print()
}

export function KotButton({ orderRef, className = "" }) {
  const [busy, setBusy] = useState(false)
  const [printed, setPrinted] = useState(false)
  const onClick = async (e) => {
    e.stopPropagation()
    if (busy) return
    setBusy(true)
    try {
      await printKot(orderRef)
      setPrinted(true)
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not print the KOT")
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" onClick={onClick} disabled={busy || !orderRef} title="Print kitchen ticket (KOT)" className={className}>
      {busy ? "..." : printed ? "KOT ✓" : "KOT"}
    </button>
  )
}

export function KotWidthSelect({ className = "" }) {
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
