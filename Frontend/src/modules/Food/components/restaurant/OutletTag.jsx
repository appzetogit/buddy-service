import { outletNameFor } from "@food/utils/outlets"

/** Small "which outlet" tag on an order; renders nothing for single-outlet owners. */
export default function OutletTag({ keys = [], name = "", className = "" }) {
  const label = name || outletNameFor(...keys)
  if (!label) return null
  return (
    <span className={`inline-flex max-w-[160px] items-center truncate rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ${className}`} title={label}>
      {label}
    </span>
  )
}
