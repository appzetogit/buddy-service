/** All handover codes of an order for the admin (restaurant/shop pickup, customer drop, per-driver codes, taxi OTPs). */
const ROLE = {
  restaurant: "border-orange-200 bg-orange-50 text-orange-700",
  seller: "border-blue-200 bg-blue-50 text-blue-700",
  customer: "border-emerald-200 bg-emerald-50 text-emerald-700",
  sender: "border-violet-200 bg-violet-50 text-violet-700",
}

export default function OtpSummary({ otps, className = "" }) {
  const list = Array.isArray(otps) ? otps.filter((o) => o?.code || o?.note) : []
  if (!list.length) return null
  return (
    <div className={className}>
      <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">OTPs of this order</p>
      <div className="space-y-2">
        {list.map((o, i) => (
          <div key={o.key || i} className={`rounded-xl border px-4 py-3 ${ROLE[o.role] || ROLE.customer}`}>
            <p className="text-[11px] font-bold uppercase leading-tight tracking-wide">{o.label}</p>
            <div className="mt-1.5 flex items-center justify-between gap-3">
              {o.code ? (
                <p className="text-2xl font-black tracking-[0.25em] text-slate-950">{o.code}</p>
              ) : (
                <p className="text-xs font-semibold text-slate-600">{o.note}</p>
              )}
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-black uppercase whitespace-nowrap ${o.verified ? "bg-emerald-600 text-white" : "bg-white/80 text-slate-500"}`}>
                {o.verified ? "Verified" : "Not used yet"}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
