/** Bill line for a member: what Premium saved, and how a delivery beyond the free distance was charged. */
export default function PremiumBillNote({ membership }) {
  if (!membership) return null
  const { limitReached, total, deliveryRule: rule, planName } = membership
  if (limitReached) return <p className="text-[11px] text-slate-500">Your {planName} free orders are used up</p>
  if (!(total > 0) && !rule) return null
  return (
    <div className="rounded-lg bg-green-50 px-2.5 py-1.5 text-[11px] text-green-800">
      {total > 0 && <p className="font-semibold">{planName} saved you ₹{total}</p>}
      {rule && (
        <p>
          Delivery free up to {rule.freeKm} km
          {rule.extraCharge > 0 ? `. ${rule.extraKm} km extra: ₹${rule.extraCharge}` : ""}
        </p>
      )}
    </div>
  )
}
