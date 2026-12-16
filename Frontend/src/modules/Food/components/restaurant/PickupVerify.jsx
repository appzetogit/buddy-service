import { useState } from "react"
import { toast } from "sonner"
import { restaurantAPI } from "@food/api"

/** Self pickup: the customer is at the counter and says the code shown in their app. */
export default function PickupVerify({ orderRef, className = "" }) {
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (busy || code.length !== 4) return
    setBusy(true)
    try {
      await restaurantAPI.completePickup(orderRef, code)
      toast.success("Code verified. Order handed to the customer")
      window.dispatchEvent(new CustomEvent("restaurantOrderStatusUpdate", { detail: {} }))
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not verify the code")
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      onClick={(e) => e.stopPropagation()} // the card behind opens the order
      className={`rounded-lg border border-orange-200 bg-orange-50 p-2 ${className}`}
    >
      <p className="mb-1.5 text-[11px] font-semibold text-orange-700">Ask the customer for the pickup code</p>
      <div className="flex items-center gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
          inputMode="numeric"
          autoComplete="off"
          placeholder="4-digit code"
          aria-label="Customer pickup code"
          className="min-w-0 flex-1 rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-base font-black tracking-widest text-slate-900 placeholder:text-xs placeholder:font-medium placeholder:tracking-normal"
        />
        <button
          type="submit"
          disabled={busy || code.length !== 4}
          className="shrink-0 rounded-lg bg-green-600 px-4 py-2 text-xs font-black text-white disabled:opacity-50"
        >
          {busy ? "..." : "Verify & Hand over"}
        </button>
      </div>
    </form>
  )
}
