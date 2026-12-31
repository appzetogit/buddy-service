import { useCallback, useEffect, useState } from "react"
import { Check, Crown, Pencil, Plus, Search, Trash2, X } from "lucide-react"
import { adminAPI } from "@food/api"
import { toast } from "sonner"
import { benefitDetail } from "@shared/membership/benefitText"

const SERVICES = [
  { key: "food", label: "Food" },
  { key: "quick", label: "Marketplace" },
  { key: "taxi", label: "Taxi" },
  { key: "parcel", label: "Parcel" },
]
const TIER_STYLE = { basic: { from: "#475569", to: "#0f172a", border: "#cbd5e1" }, silver: { from: "#0ea5e9", to: "#4f46e5", border: "#a5b4fc" }, gold: { from: "#f59e0b", to: "#ea580c", border: "#fcd34d" } }
const TIER_HEAD_UNUSED = { basic: "from-slate-600 to-slate-800", silver: "from-sky-500 to-indigo-600", gold: "from-amber-400 to-orange-600" }
// "Delivery fee (incl. speed / peak-hour charge)" -> "Delivery fee": the long text is for the form, not the card.
const shortLabel = (catalog, svc, key) => ((catalog[svc] || []).find((c) => c.key === key)?.label || key).replace(/\s*\(.*?\)\s*/g, "").replace("Multi-restaurant / split-order delivery charge", "Multi-restaurant charge").replace("Multi-store / split-order delivery charge", "Multi-store charge").replace("Extra charge for multiple pickups", "Extra pickup charge")
const TIER_TONE = { basic: "bg-slate-100 text-slate-700", silver: "bg-zinc-200 text-zinc-800", gold: "bg-amber-100 text-amber-800" }
const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const errorOf = (e, f) => e?.response?.data?.message || e?.message || f
const day = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-")
const emptyBenefits = () => Object.fromEntries(SERVICES.map((s) => [s.key, { enabled: false, charges: [], maxOrders: 0, freeKm: 0, perKm: 0, discountPercent: 0, discountMax: 0 }]))
const emptyPlan = () => ({ zones: { food: [], quick: [], taxi: [] }, name: "", tier: "basic", price: "", durationValue: 1, durationUnit: "month", description: "", audience: "all", allowedUserIds: [], isActive: true, benefits: emptyBenefits() })
const durationText = (p) => `${p.durationValue} ${p.durationUnit}${p.durationValue > 1 ? "s" : ""}`

const PAGE = 30

/** Customer list with tick boxes: search, scroll, "select all shown", load more. */
function CustomerPicker({ selected, onChange }) {
  const [q, setQ] = useState("")
  const [rows, setRows] = useState([])
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [names, setNames] = useState({})
  const idOf = (c) => String(c._id || c.id)

  const load = useCallback(async (pg, term, append) => {
    setLoading(true)
    try {
      const res = await adminAPI.getCustomers({ search: term || undefined, limit: PAGE, page: pg })
      const d = res?.data?.data || res?.data
      const list = d?.customers || d?.users || []
      setRows((prev) => (append ? [...prev, ...list] : list))
      setMore(list.length >= PAGE)
      setNames((n) => ({ ...n, ...Object.fromEntries(list.map((c) => [idOf(c), `${c.name || "Customer"} ${c.phone || ""}`])) }))
    } catch { if (!append) setRows([]) } finally { setLoading(false) }
  }, [])
  useEffect(() => {
    const t = setTimeout(() => { setPage(1); load(1, q.trim(), false) }, 300)
    return () => clearTimeout(t)
  }, [q, load])

  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const allShown = rows.length > 0 && rows.every((c) => selected.includes(idOf(c)))
  const toggleAllShown = () => onChange(allShown ? selected.filter((id) => !rows.some((c) => idOf(c) === id)) : [...new Set([...selected, ...rows.map(idOf)])])

  return (
    <div className="space-y-2">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer by name / phone / email" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      <div className="max-h-60 overflow-auto rounded-lg border border-slate-200">
        <label className="flex items-center gap-2 border-b bg-slate-50 px-3 py-2 text-xs font-bold">
          <input type="checkbox" checked={allShown} onChange={toggleAllShown} /> Select all shown ({rows.length}) · {selected.length} selected
        </label>
        {rows.map((c) => (
          <label key={idOf(c)} className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50">
            <input type="checkbox" checked={selected.includes(idOf(c))} onChange={() => toggle(idOf(c))} />
            <span>{c.name || "Customer"} <span className="text-slate-500">{c.phone} {c.email}</span></span>
          </label>
        ))}
        {!rows.length && !loading && <p className="p-3 text-center text-sm text-slate-400">No customers found</p>}
        {more && <button type="button" disabled={loading} onClick={() => { const n = page + 1; setPage(n); load(n, q.trim(), true) }} className="w-full py-2 text-sm font-semibold text-blue-600">{loading ? "Loading…" : "Load more"}</button>}
      </div>
      {selected.length > 0 && (
        <div className="flex max-h-24 flex-wrap gap-2 overflow-auto">
          {selected.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
              {names[id] || `Customer …${id.slice(-5)}`}
              <button type="button" onClick={() => toggle(id)}><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Zones of Food, Marketplace and Taxi, each its own list; tick any number. */
function ZonePicker({ zones, value, onChange }) {
  const groups = [["food", "Food zones"], ["quick", "Marketplace zones"], ["taxi", "Taxi zones"]]
  const toggle = (svc, id) => {
    const cur = value[svc] || []
    onChange({ ...value, [svc]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] })
  }
  const setAll = (svc, on) => onChange({ ...value, [svc]: on ? (zones[svc] || []).map((z) => z.id) : [] })
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {groups.map(([svc, label]) => (
        <div key={svc} className="rounded-xl border border-slate-200 p-3">
          <div className="mb-1 flex items-center justify-between"><p className="text-sm font-bold">{label}</p>
            <span className="text-xs"><button type="button" className="text-blue-600" onClick={() => setAll(svc, true)}>All</button> · <button type="button" className="text-slate-500" onClick={() => setAll(svc, false)}>None</button></span>
          </div>
          {(zones[svc] || []).map((z) => (
            <label key={z.id} className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" checked={(value[svc] || []).includes(z.id)} onChange={() => toggle(svc, z.id)} /> {z.name}</label>
          ))}
          {!(zones[svc] || []).length && <p className="text-xs text-slate-400">No zones</p>}
        </div>
      ))}
    </div>
  )
}

function PlanForm({ initial, catalog, zones, onClose, onSaved }) {
  const [plan, setPlan] = useState(initial)
  const [saving, setSaving] = useState(false)
  const set = (patch) => setPlan((p) => ({ ...p, ...patch }))
  const setBenefit = (svc, patch) => setPlan((p) => ({ ...p, benefits: { ...p.benefits, [svc]: { ...p.benefits[svc], ...patch } } }))
  const toggleCharge = (svc, key) => {
    const cur = plan.benefits[svc].charges
    const on = !cur.includes(key)
    setBenefit(svc, {
      enabled: on || cur.length > 1,
      charges: on ? [...cur, key] : cur.filter((k) => k !== key),
      // Start a newly ticked free delivery with a distance limit; the admin can change or clear it.
      ...(on && key === "delivery" && !plan.benefits[svc].freeKm ? { freeKm: 4, perKm: 10 } : {}),
    })
  }
  const save = async () => {
    try {
      setSaving(true)
      const body = { ...plan, price: Number(plan.price), durationValue: Number(plan.durationValue) }
      if (plan._id) await adminAPI.updateMembershipPlan(plan._id, body)
      else await adminAPI.createMembershipPlan(body)
      toast.success("Plan saved")
      onSaved()
    } catch (e) {
      toast.error(errorOf(e, "Could not save plan"))
    } finally {
      setSaving(false)
    }
  }
  // An empty box is 0: "no limit" for the km, "missing" (the server says so) for the amounts.
  const numberBox = (svc, field, label) => (
    <label className="block text-xs font-medium text-slate-600">
      {label}
      <input type="number" min="0" step="any" value={plan.benefits[svc][field] || ""} onChange={(e) => setBenefit(svc, { [field]: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
    </label>
  )
  const input = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-auto bg-black/40 p-4">
      <div className="w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{plan._id ? "Edit plan" : "New plan"}</h2>
          <button onClick={onClose}><X className="h-5 w-5" /></button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Plan name<input className={input} value={plan.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Buddy Gold" /></label>
          <label className="text-sm font-medium">Level
            <select className={input} value={plan.tier} onChange={(e) => set({ tier: e.target.value })}>
              <option value="basic">Basic</option><option value="silver">Silver</option><option value="gold">Gold</option>
            </select>
          </label>
          <label className="text-sm font-medium">Price paid by customer (₹)<input type="number" min="1" className={input} value={plan.price} onChange={(e) => set({ price: e.target.value })} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-medium">Active for<input type="number" min="1" className={input} value={plan.durationValue} onChange={(e) => set({ durationValue: e.target.value })} /></label>
            <label className="text-sm font-medium">&nbsp;
              <select className={input} value={plan.durationUnit} onChange={(e) => set({ durationUnit: e.target.value })}>
                <option value="day">Day(s)</option><option value="week">Week(s)</option><option value="month">Month(s)</option>
              </select>
            </label>
          </div>
          <label className="text-sm font-medium sm:col-span-2">Description (shown to customer)<input className={input} value={plan.description} onChange={(e) => set({ description: e.target.value })} /></label>
        </div>

        <h3 className="mt-5 text-sm font-bold uppercase tracking-wide text-slate-500">What becomes free (tick per service)</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {SERVICES.map((s) => (
            <div key={s.key} className="rounded-xl border border-slate-200 p-3">
              <p className="mb-2 text-sm font-bold">{s.label}</p>
              {(catalog[s.key] || []).map((c) => (
                <div key={c.key}>
                  <label className="flex items-center gap-2 py-0.5 text-sm">
                    <input type="checkbox" checked={plan.benefits[s.key].charges.includes(c.key)} onChange={() => toggleCharge(s.key, c.key)} />
                    {c.label}
                  </label>
                  {plan.benefits[s.key].charges.includes(c.key) && (c.key === "delivery" || c.key === "fareDiscount") && (
                    <div className="mb-2 ml-6 rounded-lg bg-emerald-50 p-2">
                      <div className="grid grid-cols-2 gap-2">
                        {c.key === "delivery"
                          ? <>{numberBox(s.key, "freeKm", "Free up to (km)")}{numberBox(s.key, "perKm", "After that, ₹ per km")}</>
                          : <>{numberBox(s.key, "discountPercent", "Cashback %")}{numberBox(s.key, "discountMax", "Maximum ₹ per trip")}</>}
                      </div>
                      <p className="mt-1.5 text-[11px] text-slate-600">
                        {c.key === "delivery"
                          ? `${benefitDetail(c.key, plan.benefits[s.key]) || "No km limit: delivery is free at any distance"}. A member never pays more than the normal delivery fee.`
                          : "Goes to the customer's wallet when the trip is completed. The driver is paid in full."}
                      </p>
                    </div>
                  )}
                </div>
              ))}
              <label className="mt-2 block text-xs font-medium text-slate-600">
                Free for how many orders in the plan period? (0 = unlimited)
                <input type="number" min="0" className={`${input} mt-1`} value={plan.benefits[s.key].maxOrders} onChange={(e) => setBenefit(s.key, { maxOrders: Number(e.target.value) || 0 })} />
              </label>
            </div>
          ))}
        </div>

        <h3 className="mt-5 text-sm font-bold uppercase tracking-wide text-slate-500">Who can see this plan</h3>
        <div className="mt-2 flex gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={plan.audience === "all"} onChange={() => set({ audience: "all" })} /> All customers</label>
          <label className="flex items-center gap-2"><input type="radio" checked={plan.audience === "selected"} onChange={() => set({ audience: "selected" })} /> Only selected customers</label>
          <label className="flex items-center gap-2"><input type="radio" checked={plan.audience === "zones"} onChange={() => set({ audience: "zones" })} /> Customers of chosen zones</label>
        </div>
        {plan.audience === "selected" && <div className="mt-2"><CustomerPicker selected={plan.allowedUserIds.map(String)} onChange={(ids) => set({ allowedUserIds: ids })} /></div>}
        {plan.audience === "zones" && (
          <div className="mt-2">
            <p className="mb-2 text-xs text-slate-500">A customer sees this plan if their saved address or last location is inside any ticked zone (Food, Marketplace or Taxi).</p>
            <ZonePicker zones={zones} value={plan.zones || {}} onChange={(z) => set({ zones: z })} />
          </div>
        )}

        <label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={plan.isActive} onChange={(e) => set({ isActive: e.target.checked })} /> Plan is on sale</label>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Cancel</button>
          <button onClick={save} disabled={saving} className="rounded-lg bg-green-600 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving…" : "Save plan"}</button>
        </div>
      </div>
    </div>
  )
}

function MemberDetail({ id, onClose }) {
  const [m, setM] = useState(null)
  useEffect(() => {
    adminAPI.getMembershipMember(id).then((r) => setM(r?.data?.data)).catch((e) => toast.error(errorOf(e, "Could not load")))
  }, [id])
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-auto bg-black/40 p-4">
      <div className="w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">Membership details</h2><button onClick={onClose}><X className="h-5 w-5" /></button></div>
        {!m ? <p className="text-sm text-slate-500">Loading…</p> : (
          <div className="space-y-4 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <p><b>Customer:</b> {m.user?.name || "-"} · {m.user?.phone || ""} {m.user?.email || ""}</p>
              <p><b>Plan:</b> {m.plan?.name} ({m.plan?.tier}) · {m.status}</p>
              <p><b>Valid:</b> {day(m.startsAt)} → {day(m.expiresAt)}</p>
              <p><b>Paid:</b> {inr(m.payment?.amount)} on {day(m.payment?.paidAt)}</p>
              <p className="sm:col-span-2 break-all text-xs text-slate-500">Razorpay order {m.payment?.razorpayOrderId} · payment {m.payment?.razorpayPaymentId}</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              {SERVICES.map((s) => (
                <div key={s.key} className="rounded-lg border border-slate-200 p-2">
                  <p className="font-bold">{s.label}</p>
                  <p>Used: {m.usage?.[s.key] || 0}</p>
                  <p>Left: {m.remaining?.[s.key] == null ? (m.plan?.benefits?.[s.key]?.enabled ? "Unlimited" : "-") : m.remaining[s.key]}</p>
                  <p>Free given: {inr(m.savings?.[s.key])}</p>
                </div>
              ))}
            </div>
            <div>
              <p className="mb-1 font-bold">Usage history</p>
              <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50"><tr><th className="p-2">When</th><th className="p-2">Service</th><th className="p-2">Order</th><th className="p-2">Made free</th><th className="p-2">Saved</th><th className="p-2">Status</th></tr></thead>
                  <tbody>
                    {(m.usageLogs || []).map((u) => (
                      <tr key={u._id} className="border-t">
                        <td className="p-2">{day(u.createdAt)}</td><td className="p-2">{u.service}</td><td className="p-2">{u.refLabel}</td>
                        <td className="p-2">{Object.entries(u.waived || {}).map(([k, v]) => `${k} ${inr(v)}`).join(", ")}</td>
                        <td className="p-2">{inr(u.totalSaved)}</td><td className="p-2">{u.status}</td>
                      </tr>
                    ))}
                    {!m.usageLogs?.length && <tr><td colSpan="6" className="p-3 text-center text-slate-400">Not used yet</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default function Memberships() {
  const [tab, setTab] = useState("plans")
  const [plans, setPlans] = useState([])
  const [catalog, setCatalog] = useState({})
  const [zones, setZones] = useState({})
  const [stats, setStats] = useState(null)
  const [members, setMembers] = useState({ items: [], total: 0 })
  const [q, setQ] = useState("")
  const [status, setStatus] = useState("")
  const [editing, setEditing] = useState(null)
  const [detailId, setDetailId] = useState(null)

  const loadPlans = useCallback(async () => {
    try {
      const [p, meta, s] = await Promise.all([adminAPI.getMembershipPlans(), adminAPI.getMembershipMeta(), adminAPI.getMembershipStats()])
      setPlans(p?.data?.data?.plans || [])
      setCatalog(meta?.data?.data?.catalog || {})
      adminAPI.getMembershipZones().then((z) => setZones(z?.data?.data || {})).catch(() => {})
      setStats(s?.data?.data || null)
    } catch (e) { toast.error(errorOf(e, "Failed to load memberships")) }
  }, [])
  const loadMembers = useCallback(async () => {
    try {
      const r = await adminAPI.getMembershipMembers({ q: q.trim() || undefined, status: status || undefined, limit: 50 })
      setMembers(r?.data?.data || { items: [], total: 0 })
    } catch (e) { toast.error(errorOf(e, "Failed to load members")) }
  }, [q, status])
  useEffect(() => { loadPlans() }, [loadPlans])
  useEffect(() => { if (tab === "members") { const t = setTimeout(loadMembers, 250); return () => clearTimeout(t) } }, [tab, loadMembers])

  const openEdit = (p) => setEditing(p ? { ...p, price: p.price, benefits: { ...emptyBenefits(), ...p.benefits }, allowedUserIds: (p.allowedUserIds || []).map(String), zones: { food: (p.zones?.food || []).map(String), quick: (p.zones?.quick || []).map(String), taxi: (p.zones?.taxi || []).map(String) } } : emptyPlan())
  const remove = async (p) => {
    if (!window.confirm(`Delete "${p.name}"? Plans already bought by customers stay valid.`)) return
    try { await adminAPI.deleteMembershipPlan(p._id); toast.success("Done"); loadPlans() } catch (e) { toast.error(errorOf(e, "Could not delete")) }
  }

  const Card = ({ label, value, hint }) => (
    <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold uppercase text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold">{value}</p>{hint && <p className="text-xs text-slate-400">{hint}</p>}</div>
  )

  return (
    <div className="space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900"><Crown className="h-5 w-5" /> Sooper Buddy Premium Membership</h1>
          <p className="text-sm text-slate-500">Create Basic / Silver / Gold plans, choose which charges become free in Food, Marketplace, Taxi and Parcel, and track who bought and used them.</p>
        </div>
        {tab === "plans" && <button onClick={() => openEdit(null)} className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-bold text-white"><Plus className="h-4 w-4" /> New plan</button>}
      </div>

      {stats && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card label="Membership revenue" value={inr(stats.revenue)} hint={`${stats.sold} sold`} />
          <Card label="Active members" value={stats.activeMembers} />
          <Card label="Free charges borne by platform" value={inr(stats.absorbedByPlatform)} hint={SERVICES.map((s) => `${s.label} ${inr(stats.byService?.[s.key]?.saved)}`).join(" · ")} />
          <Card label="Net (revenue − free charges)" value={inr(stats.net)} />
        </div>
      )}

      <div className="flex gap-2">
        {[["plans", "Plans"], ["members", "Members & payments"]].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === k ? "bg-green-600 text-white" : "bg-white text-slate-700 border border-slate-200"}`}>{l}</button>
        ))}
      </div>

      {tab === "plans" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => {
            const t = TIER_STYLE[p.tier] || TIER_STYLE.basic
            const zoneCount = (p.zones?.food?.length || 0) + (p.zones?.quick?.length || 0) + (p.zones?.taxi?.length || 0)
            const shownTo = p.audience === "all" ? "All customers" : p.audience === "zones" ? `Customers of ${zoneCount} chosen zone(s)` : `${p.allowedUserIds?.length || 0} selected customer(s)`
            const days = p.durationDays || 0
            // Inline colours on purpose: the admin theme restyles stat-like cards and Tailwind colour classes.
            return (
              <div key={p._id} style={{ borderColor: t.border, borderWidth: 2, borderStyle: "solid", opacity: p.isActive ? 1 : 0.75 }} className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm">
                <div style={{ background: `linear-gradient(135deg, ${t.from}, ${t.to})`, color: "#fff", padding: "12px 16px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ background: "#fff", color: t.to, borderRadius: 999, padding: "2px 10px", fontSize: 10, fontWeight: 800, letterSpacing: 1.2 }}>{p.tier.toUpperCase()}</span>
                    <span style={{ background: p.isActive ? "rgba(255,255,255,0.25)" : "#dc2626", borderRadius: 999, padding: "2px 8px", fontSize: 10, fontWeight: 700 }}>{p.isActive ? "ON SALE" : "OFF"}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 6 }}>
                    <p style={{ fontSize: 17, fontWeight: 800 }}>{p.name}</p>
                    <p><span style={{ fontSize: 26, fontWeight: 800 }}>{inr(p.price)}</span> <span style={{ fontSize: 12, opacity: 0.9 }}>/ {durationText(p)}</span></p>
                  </div>
                  <p style={{ fontSize: 11, opacity: 0.9, marginTop: 2 }}>Valid {days} day{days === 1 ? "" : "s"} from purchase</p>
                </div>

                <div style={{ display: "flex", borderBottom: "1px solid #e2e8f0", background: "#f8fafc" }}>
                  {[["Bought", p.sold || 0], ["Active now", p.activeNow || 0], ["Revenue", inr(p.revenue)]].map(([l, v]) => (
                    <div key={l} style={{ flex: 1, padding: "5px 8px", textAlign: "center" }}>
                      <p style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>{v}</p>
                      <p style={{ fontSize: 10, color: "#64748b" }}>{l}</p>
                    </div>
                  ))}
                </div>

                <div className="flex-1" style={{ padding: "10px 16px", display: "grid", gap: 8 }}>
                  {SERVICES.filter((s) => p.benefits?.[s.key]?.enabled).map((s) => {
                    const b = p.benefits[s.key]
                    return (
                      <div key={s.key}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                          <span style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>{s.label}</span>
                          <span style={{ fontSize: 10, fontWeight: 700, borderRadius: 6, padding: "1px 7px", background: "#eef2ff", color: "#4338ca" }}>
                            {b.maxOrders ? `${b.maxOrders} free orders` : "Unlimited"}
                          </span>
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                          {b.charges.map((c) => (
                            <span key={c} style={{ display: "inline-flex", alignItems: "center", gap: 3, background: "#ecfdf5", color: "#047857", border: "1px solid #a7f3d0", borderRadius: 999, padding: "1px 8px", fontSize: 11, fontWeight: 600 }}>
                              <Check style={{ width: 10, height: 10 }} />{shortLabel(catalog, s.key, c)}{benefitDetail(c, b) ? `: ${benefitDetail(c, b)}` : ""}
                            </span>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                  {SERVICES.some((s) => !p.benefits?.[s.key]?.enabled) && (
                    <p style={{ fontSize: 11, color: "#94a3b8" }}>Not included: {SERVICES.filter((s) => !p.benefits?.[s.key]?.enabled).map((s) => s.label).join(", ")}</p>
                  )}
                </div>

                <div style={{ borderTop: "1px solid #e2e8f0", padding: "8px 16px" }}>
                  <p style={{ fontSize: 11, color: "#475569", marginBottom: 6 }}><b>Shown to:</b> {shownTo}</p>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => openEdit(p)} style={{ flex: 1, border: "1px solid #cbd5e1", borderRadius: 8, padding: "5px 0", fontSize: 13, fontWeight: 700, color: "#0f172a", background: "#fff" }}><Pencil style={{ width: 14, height: 14, display: "inline", marginRight: 6 }} />Edit</button>
                    <button onClick={() => remove(p)} style={{ flex: 1, border: "1px solid #fecaca", borderRadius: 8, padding: "5px 0", fontSize: 13, fontWeight: 700, color: "#dc2626", background: "#fff" }}><Trash2 style={{ width: 14, height: 14, display: "inline", marginRight: 6 }} />Delete</button>
                  </div>
                </div>
              </div>
            )
          })}
          {!plans.length && <p className="text-sm text-slate-500">No plans yet. Click "New plan".</p>}
        </div>
      )}

      {tab === "members" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="mb-3 flex flex-wrap gap-2">
            <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer" className="rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm" /></div>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="">All</option><option value="active">Active</option><option value="expired">Expired</option></select>
          </div>
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-2">Customer</th><th className="p-2">Plan</th><th className="p-2">Status</th><th className="p-2">Valid</th><th className="p-2">Paid</th><th className="p-2">Orders used</th><th className="p-2">Free given</th></tr></thead>
              <tbody>
                {members.items.map((m) => (
                  <tr key={m._id} onClick={() => setDetailId(m._id)} className="cursor-pointer border-t hover:bg-slate-50">
                    <td className="p-2">{m.user?.name || "-"}<br /><span className="text-xs text-slate-500">{m.user?.phone}</span></td>
                    <td className="p-2">{m.plan?.name}</td>
                    <td className="p-2 capitalize">{m.status}</td>
                    <td className="p-2 text-xs">{day(m.startsAt)} → {day(m.expiresAt)}</td>
                    <td className="p-2">{inr(m.payment?.amount)}</td>
                    <td className="p-2 text-xs">{SERVICES.filter((s) => m.plan?.benefits?.[s.key]?.enabled).map((s) => `${s.label} ${m.usage?.[s.key] || 0}`).join(" · ")}</td>
                    <td className="p-2">{inr(SERVICES.reduce((a, s) => a + (m.savings?.[s.key] || 0), 0))}</td>
                  </tr>
                ))}
                {!members.items.length && <tr><td colSpan="7" className="p-6 text-center text-slate-400">No memberships yet</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && <PlanForm initial={editing} catalog={catalog} zones={zones} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); loadPlans() }} />}
      {detailId && <MemberDetail id={detailId} onClose={() => setDetailId(null)} />}
    </div>
  )
}
