import { rateText } from "./CommissionLines"

/** `commission` = { type, value, own } of one dish / add-on. */
export default function CommissionBadge({ commission }) {
  if (!commission) return null
  return (
    <span className="whitespace-nowrap text-sm font-medium text-slate-800">
      {rateText(commission)}{commission.own && commission.type === "amount" ? " per piece" : ""}
      <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-semibold ${commission.own ? "bg-violet-100 text-violet-700" : "bg-slate-100 text-slate-500"}`}>
        {commission.own ? "Own" : "Restaurant"}
      </span>
    </span>
  )
}
