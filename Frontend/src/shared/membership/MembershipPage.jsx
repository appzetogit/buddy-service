import { useCallback, useEffect, useState } from "react"
import { Crown, Check } from "lucide-react"
import { toast } from "sonner"
import apiClient from "@food/api/axios"
import { initRazorpayPayment } from "@food/utils/razorpay"
import { benefitDetail } from "./benefitText"

/**
 * Customer membership screen, shared by the Food, Marketplace and Taxi apps (one account).
 * Shows the active plan with what is left, plans the customer may buy, and the usage history.
 */
const SERVICES = [
  { key: "food", label: "Food" },
  { key: "quick", label: "Marketplace" },
  { key: "taxi", label: "Taxi" },
  { key: "parcel", label: "Parcel" },
]
const TIER = { basic: "from-slate-500 to-slate-700", silver: "from-zinc-400 to-zinc-600", gold: "from-amber-400 to-orange-500" }
const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const day = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-")
const cfg = { contextModule: "user" }
const errorOf = (e, f) => e?.response?.data?.message || e?.message || f

export default function MembershipPage() {
  const [plans, setPlans] = useState([])
  const [me, setMe] = useState(null)
  const [catalog, setCatalog] = useState({})
  const [buying, setBuying] = useState("")
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const [p, m] = await Promise.all([apiClient.get("/membership/plans", cfg), apiClient.get("/membership/me", cfg)])
      setPlans(p?.data?.data?.plans || [])
      setMe(m?.data?.data || null)
      setCatalog(m?.data?.data?.catalog || {})
    } catch (e) {
      toast.error(errorOf(e, "Could not load membership"))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const chargeLabel = (svc, key) => (catalog[svc] || []).find((c) => c.key === key)?.label || key
  const benefitList = (svc, b) => b.charges
    .map((c) => {
      const detail = benefitDetail(c, b)
      return c === "fareDiscount" ? detail : `free ${chargeLabel(svc, c)}${detail ? ` (${detail})` : ""}`
    })
    .join(", ")
  const active = me?.active

  const buy = async (plan) => {
    try {
      setBuying(plan._id)
      const res = await apiClient.post("/membership/purchase", { planId: plan._id }, cfg)
      const rz = res?.data?.data?.razorpay
      const finish = async (r) => {
        try {
          await apiClient.post("/membership/verify", {
            razorpayOrderId: r.razorpay_order_id || rz.orderId,
            razorpayPaymentId: r.razorpay_payment_id || "dev_payment",
            razorpaySignature: r.razorpay_signature || "",
          }, cfg)
          toast.success("Membership activated!")
          load()
        } catch (e) { toast.error(errorOf(e, "Payment received but activation failed. Please contact support.")) }
        finally { setBuying("") }
      }
      if (String(rz.orderId).startsWith("order_dev_")) return finish({})
      await initRazorpayPayment({
        key: rz.key, amount: rz.amount, currency: rz.currency, order_id: rz.orderId,
        name: "Sooper Buddy", description: `${plan.name} membership`,
        handler: finish,
        onError: (err) => { toast.error(err?.description || "Payment failed"); setBuying("") },
        onClose: () => setBuying(""),
      })
    } catch (e) {
      toast.error(errorOf(e, "Could not start payment"))
      setBuying("")
    }
  }

  if (loading) return <div className="p-6 text-center text-sm text-slate-500">Loading…</div>

  return (
    <div className="mx-auto max-w-2xl space-y-5 p-4 pb-24">
      <h1 className="flex items-center gap-2 text-xl font-bold"><Crown className="h-5 w-5 text-amber-500" /> Sooper Buddy Premium</h1>

      {active && (
        <div className={`rounded-2xl bg-gradient-to-br ${TIER[active.plan?.tier] || TIER.basic} p-4 text-white shadow`}>
          <p className="text-xs uppercase tracking-wider opacity-80">Your plan</p>
          <p className="text-2xl font-bold">{active.plan?.name}</p>
          <p className="text-sm opacity-90">Valid till {day(active.expiresAt)}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {SERVICES.filter((s) => active.plan?.benefits?.[s.key]?.enabled).map((s) => (
              <div key={s.key} className="rounded-xl bg-white/15 p-2 text-sm">
                <p className="font-bold">{s.label}</p>
                <p className="text-xs">{active.remaining?.[s.key] == null ? "Unlimited orders" : `${active.remaining[s.key]} free order(s) left`}</p>
                {benefitDetail("delivery", active.plan.benefits[s.key]) && active.plan.benefits[s.key].charges.includes("delivery") && <p className="text-xs">Delivery: {benefitDetail("delivery", active.plan.benefits[s.key])}</p>}
                <p className="text-xs">Saved {inr(active.savings?.[s.key])}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-500">{active ? "Plans" : "Choose a plan"}</h2>
        <div className="space-y-3">
          {plans.map((p) => (
            <div key={p._id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between">
                <div><p className="text-lg font-bold">{p.name}</p><p className="text-xs uppercase text-slate-500">{p.tier} · {p.durationValue} {p.durationUnit}{p.durationValue > 1 ? "s" : ""}</p></div>
                <p className="text-xl font-bold">{inr(p.price)}</p>
              </div>
              {p.description && <p className="mt-1 text-sm text-slate-600">{p.description}</p>}
              <ul className="mt-2 space-y-1 text-sm">
                {SERVICES.filter((s) => p.benefits?.[s.key]?.enabled).map((s) => (
                  <li key={s.key} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
                    <span><b>{s.label}:</b> {benefitList(s.key, p.benefits[s.key])} on {p.benefits[s.key].maxOrders ? `${p.benefits[s.key].maxOrders} orders` : "all orders"}</span>
                  </li>
                ))}
              </ul>
              <button disabled={Boolean(active) || buying === p._id} onClick={() => buy(p)} className="mt-3 w-full rounded-xl bg-green-600 py-2.5 text-sm font-bold text-white disabled:opacity-40">
                {active ? "You already have a plan" : buying === p._id ? "Please wait…" : `Buy for ${inr(p.price)}`}
              </button>
            </div>
          ))}
          {!plans.length && <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">No plans available right now.</p>}
        </div>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-500">My memberships</h2>
        {(me?.history || []).map((h) => (
          <div key={h._id} className="mb-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
            <b>{h.plan?.name}</b> · {inr(h.payment?.amount)} · {day(h.startsAt)} → {day(h.expiresAt)} <span className="capitalize text-slate-500">({h.status})</span>
          </div>
        ))}
        {!me?.history?.length && <p className="text-sm text-slate-400">No purchases yet</p>}
      </div>

      <div>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-500">Where I used it</h2>
        <div className="space-y-2">
          {(me?.usageLogs || []).map((u) => (
            <div key={u._id} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
              <div className="flex justify-between"><b>{SERVICES.find((s) => s.key === u.service)?.label} · {u.refLabel}</b><span className={u.status === "reverted" ? "text-slate-400 line-through" : "font-bold text-green-700"}>{inr(u.totalSaved)}</span></div>
              <p className="text-xs text-slate-500">{day(u.createdAt)} · {Object.entries(u.waived || {}).map(([k, v]) => `${chargeLabel(u.service, k)} ${inr(v)}`).join(", ")}{u.status === "reverted" ? " · order cancelled, benefit returned" : ""}</p>
            </div>
          ))}
          {!me?.usageLogs?.length && <p className="text-sm text-slate-400">You have not used it yet</p>}
        </div>
      </div>
    </div>
  )
}
