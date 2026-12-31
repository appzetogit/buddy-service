const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

/** "12%" or "₹5" */
export const rateText = (c) => (c?.type === "amount" ? inr(c.value) : `${Number(c?.value) || 0}%`)

/** How an order's commission adds up. The server sends `lines` only when an item has its own rate. */
export default function CommissionLines({ lines }) {
  if (!lines?.length) return null
  return (
    <ul className="space-y-1 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
      {lines.map((l, i) => (
        <li key={i} className="flex justify-between gap-3">
          <span>{l.name}{l.quantity ? ` x${l.quantity}` : ""} ({l.type === "amount" ? `${rateText(l)}${l.quantity ? " each" : " per order"}` : `${rateText(l)} of ${inr(l.amount)}`})</span>
          <span className="shrink-0 font-medium">-{inr(l.commission)}</span>
        </li>
      ))}
    </ul>
  )
}
