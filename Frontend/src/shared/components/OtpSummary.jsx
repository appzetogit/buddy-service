/** All handover codes of an order for the admin (restaurant/shop pickup, customer drop, per-driver codes, taxi OTPs). */
const ROLE = {
  restaurant: "border-orange-200 bg-orange-50 text-orange-700",
  seller: "border-blue-200 bg-blue-50 text-blue-700",
  customer: "border-emerald-200 bg-emerald-50 text-emerald-700",
  sender: "border-violet-200 bg-violet-50 text-violet-700",
}

export default function OtpSummary({ otps, className = "" }) {
  const list = Array.isArray(otps) ? otps.filter((o) => o?.code) : []
  if (!list.length) return null
  return (
    <div className={className}>
      <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">OTPs of this order</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {list.map((o, i) => (
          <div key={o.key || i} className={`rounded-lg border px-3 py-2 ${ROLE[o.role] || ROLE.customer}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-wider">{o.label}</p>
              <span className={`rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${o.verified ? "bg-emerald-600 text-white" : "bg-white/80 text-slate-500"}`}>
                {o.verified ? "Verified" : "Not used yet"}
              </span>
            </div>
            <p className="mt-0.5 text-xl font-black tracking-[0.25em] text-slate-950">{o.code}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
