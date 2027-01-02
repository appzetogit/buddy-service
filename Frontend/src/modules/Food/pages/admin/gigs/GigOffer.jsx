import { useEffect, useState } from "react"
import { adminAPI } from "@food/api"
import { toast } from "sonner"
import GigOfferDetails from "@/modules/DeliveryV2/components/GigOfferDetails"

const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`
const errorOf = (e, fallback) => e?.response?.data?.message || fallback
const hm = (minutes) => `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`

const PAUSE = { offline: "Offline", no_gps: "App closed or GPS off", outside_zone: "Outside the zone", no_slot: "No slot right now" }
const STATUS = {
  running: ["Running", "bg-blue-50 text-blue-700"],
  completed: ["Completed, to pay", "bg-amber-50 text-amber-700"],
  paid: ["Paid", "bg-emerald-50 text-emerald-700"],
  failed: ["Not completed", "bg-red-50 text-red-700"],
}
const SERVICES = [["food", "Food"], ["quickCommerce", "Marketplace"], ["taxi", "Taxi"]]
const SERVICE_LABEL = Object.fromEntries(SERVICES)
const TABS = [["completed", "To pay"], ["running", "Running"], ["paid", "Paid"], ["failed", "Not completed"], ["", "All"]]
const REFRESH_MS = 30000

const noteOf = (d) => {
  if (d.status === "running") return d.isCounting ? "Timer running" : PAUSE[d.pauseReason] || "Waiting"
  if (d.status === "failed") return d.failReason === "rejects" ? "Rejected too many orders" : "Hours not completed"
  const time = d.paidAt || d.completedAt
  return time ? new Date(time).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : ""
}

/** "Indore (Food, Taxi)": zones of the same name are shown once with their services. */
const zoneText = (zones = []) => {
  const byName = new Map()
  zones.forEach((z) => byName.set(z.name, [...(byName.get(z.name) || []), SERVICE_LABEL[z.service]]))
  return [...byName].map(([name, services]) => ({ name, services: services.join(", ") }))
}

const field = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-green-600"

function Settings() {
  const [form, setForm] = useState(null)
  const [zones, setZones] = useState({})
  const [saving, setSaving] = useState(false)

  const fill = (offer) => setForm({
    isActive: offer.isActive,
    amount: offer.amount,
    hours: offer.requiredMinutes / 60,
    graceMinutes: offer.graceMinutes,
    maxRejects: offer.maxRejects ?? "",
    zones: Object.fromEntries(SERVICES.map(([s]) => [s, (offer.zones?.[s] || []).map(String)])),
    popupTitle: offer.popupTitle,
    message: offer.message,
    rules: offer.rules.join("\n"),
  })
  useEffect(() => {
    adminAPI.getGigOffer()
      .then((res) => {
        fill(res.data.data.offer)
        setZones(res.data.data.zones)
      })
      .catch((e) => toast.error(errorOf(e, "Could not load the offer")))
  }, [])

  const save = async (event) => {
    event.preventDefault()
    try {
      setSaving(true)
      const res = await adminAPI.saveGigOffer({
        isActive: form.isActive,
        amount: form.amount,
        requiredMinutes: Math.round(Number(form.hours) * 60),
        graceMinutes: form.graceMinutes,
        maxRejects: form.maxRejects === "" ? null : form.maxRejects,
        zones: form.zones,
        popupTitle: form.popupTitle,
        message: form.message,
        rules: form.rules.split("\n"),
      })
      fill(res.data.data.offer)
      toast.success(form.isActive ? "Saved. The offer is ON" : "Saved. The offer is OFF")
    } catch (e) {
      toast.error(errorOf(e, "Could not save the offer"))
    } finally {
      setSaving(false)
    }
  }

  if (!form) return <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading...</div>
  const input = (key, label, hint, props) => (
    <label className="block text-sm font-semibold text-slate-700">
      {label}
      <input type="number" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={field} {...props} />
      <span className="mt-1 block text-xs font-normal text-slate-600">{hint}</span>
    </label>
  )
  return (
    <form onSubmit={save} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900">Offer settings</h2>
        <div className="flex gap-2">
          {[[true, "ON"], [false, "OFF"]].map(([on, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={form.isActive === on}
              onClick={() => setForm({ ...form, isActive: on })}
              className={`rounded-lg border px-4 py-1.5 text-sm font-bold ${form.isActive === on ? (on ? "border-green-700 bg-green-700 text-white" : "border-slate-700 bg-slate-700 text-white") : "border-slate-300 bg-white text-slate-700"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {input("amount", "Extra amount (₹)", "Paid on top of order earnings", { min: 1, required: true })}
        {input("hours", "Hours in a day", "Booked as gig slots and worked", { min: 1, max: 24, step: 0.5, required: true })}
        {input("graceMinutes", "Allowed break (minutes)", "For network trouble, checked at the end of the day", { min: 0, required: true })}
        {input("maxRejects", "Rejects allowed in a day", "Leave empty for no limit", { min: 0 })}
      </div>
      <div>
        <div className="text-sm font-semibold text-slate-700">Zones</div>
        <div className="mt-2 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {SERVICES.map(([service, label]) => {
            const list = zones[service] || []
            const picked = form.zones[service]
            const setPicked = (ids) => setForm({ ...form, zones: { ...form.zones, [service]: ids } })
            const all = list.length > 0 && picked.length === list.length
            return (
              <fieldset key={service} className="rounded-lg border border-slate-200 p-3">
                <legend className="px-1 text-sm font-bold text-slate-900">{label} ({picked.length} of {list.length})</legend>
                <button type="button" onClick={() => setPicked(all ? [] : list.map((z) => z.id))} className="text-sm font-semibold text-green-700">
                  {all ? "Remove all" : "Select all"}
                </button>
                <div className="mt-2 flex max-h-56 flex-wrap gap-2 overflow-y-auto">
                  {list.map((z) => {
                    const on = picked.includes(z.id)
                    return (
                      <label key={z.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold capitalize ${on ? "border-green-600 text-green-700" : "border-slate-300 text-slate-700"}`}>
                        <input type="checkbox" checked={on} onChange={() => setPicked(on ? picked.filter((id) => id !== z.id) : [...picked, z.id])} />
                        {z.name}{z.active ? "" : " (inactive)"}
                      </label>
                    )
                  })}
                  {list.length === 0 && <span className="text-sm text-slate-600">No zones yet</span>}
                </div>
              </fieldset>
            )
          })}
        </div>
        <p className="mt-2 text-xs text-slate-600">A rider gets the offer when any of their zones is picked. Only time inside those zones, in gig slots of those services, counts. Changes apply to shifts that start after you save.</p>
      </div>

      <div className="grid grid-cols-1 gap-5 border-t border-slate-200 pt-4 lg:grid-cols-2">
        <div className="space-y-4">
          <h3 className="text-base font-bold text-slate-900">Popup in the driver app</h3>
          <label className="block text-sm font-semibold text-slate-700">
            Title
            <input value={form.popupTitle} maxLength={80} required onChange={(e) => setForm({ ...form, popupTitle: e.target.value })} className={field} />
          </label>
          <label className="block text-sm font-semibold text-slate-700">
            Message
            <textarea value={form.message} maxLength={1000} rows={4} onChange={(e) => setForm({ ...form, message: e.target.value })} className={field} />
          </label>
          <label className="block text-sm font-semibold text-slate-700">
            Rules, one on each line
            <textarea value={form.rules} rows={7} onChange={(e) => setForm({ ...form, rules: e.target.value })} className={field} />
          </label>
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900">What the driver sees</h3>
          <div className="mt-3 max-w-sm rounded-lg border border-slate-300 bg-white p-5">
            <GigOfferDetails
              offer={{ amount: Number(form.amount) || 0, requiredMinutes: Number(form.hours) * 60 || 0, maxRejects: form.maxRejects === "" ? null : Number(form.maxRejects) }}
              popup={{ title: form.popupTitle, message: form.message, rules: form.rules.split("\n").map((r) => r.trim()).filter(Boolean) }}
            />
          </div>
        </div>
      </div>
      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="rounded-lg bg-green-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60">
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </form>
  )
}

/** Full day offer: the admin sets it, sees who is completing it, and adds the amount to the rider's wallet. */
export default function GigOffer() {
  const [tab, setTab] = useState("completed")
  const [date, setDate] = useState("")
  const [data, setData] = useState(null)
  const [paying, setPaying] = useState("")
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let alive = true
    const load = (quiet) => adminAPI.getGigOfferRiders({ ...(date ? { date } : {}), ...(tab ? { status: tab } : {}) })
      .then((res) => alive && setData(res.data.data))
      .catch((e) => alive && !quiet && toast.error(errorOf(e, "Could not load the riders")))
    load()
    const timer = setInterval(() => { if (!document.hidden) load(true) }, REFRESH_MS)
    return () => { alive = false; clearInterval(timer) }
  }, [tab, date, version])

  const pay = async (d) => {
    if (!window.confirm(`Add ${inr(d.amount)} to ${d.name || "this rider"}'s wallet for ${d.date}?`)) return
    try {
      setPaying(d.id)
      await adminAPI.payGigOffer(d.id)
      toast.success(`${inr(d.amount)} added to ${d.name || "the rider"}'s wallet`)
    } catch (e) {
      toast.error(errorOf(e, "Could not add the amount"))
    } finally {
      setPaying("")
      setVersion((v) => v + 1)
    }
  }

  const counts = data?.counts || {}
  const countOf = (key) => (key ? counts[key]?.riders || 0 : Object.values(counts).reduce((sum, c) => sum + c.riders, 0))
  const days = data?.days || []

  return (
    <div className="space-y-5 p-4 lg:p-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Full Day Offer</h1>
        <p className="text-sm text-slate-600">Riders who book and work the full hours in gig slots get a fixed extra amount. You add it to their wallet here.</p>
      </div>

      <Settings />

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {TABS.map(([key, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${tab === key ? "border-green-700 bg-green-700 text-white" : "border-slate-300 bg-white text-slate-700"}`}
            >
              {label} ({countOf(key)})
            </button>
          ))}
          <label className="ml-auto flex items-center gap-2 text-sm font-semibold text-slate-700">
            Date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-normal" />
          </label>
          {date && <button type="button" onClick={() => setDate("")} className="text-sm font-semibold text-green-700">All dates</button>}
        </div>
        <p className="mt-3 text-sm text-slate-600">
          To pay: <strong className="text-slate-900">{inr(counts.completed?.amount)}</strong> · Paid: <strong className="text-slate-900">{inr(counts.paid?.amount)}</strong>{date ? " on this date" : " on all dates"}
        </p>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs font-bold uppercase text-slate-600">
              <tr>{["Date", "Rider", "Zone", "Worked", "Slots", "Orders", "Rejects", "Amount", "Status", ""].map((h, i) => <th key={i} className="px-3 py-3">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {days.map((d) => (
                <tr key={d.id}>
                  <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-800">{d.date}</td>
                  <td className="px-3 py-3"><div className="font-semibold text-slate-900">{d.name || "Driver removed"}</div><div className="text-xs text-slate-600">{d.phone}</div></td>
                  <td className="px-3 py-3 text-slate-700">{zoneText(d.zones).map((z) => <div key={z.name}><div className="font-semibold">{z.name}</div><div className="text-xs text-slate-600">{z.services}</div></div>)}</td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <div className="font-semibold text-slate-900">{hm(d.workedMinutes)} <span className="font-normal text-slate-600">of {hm(d.requiredMinutes)}</span></div>
                    <div className="mt-1 h-1.5 w-32 rounded-full bg-slate-200"><div className="h-1.5 rounded-full bg-green-600" style={{ width: `${Math.min(100, (d.workedMinutes / d.requiredMinutes) * 100)}%` }} /></div>
                  </td>
                  <td className="px-3 py-3 text-slate-700">{d.bookedSlots}</td>
                  <td className="px-3 py-3 text-slate-700">{d.orders}</td>
                  <td className="px-3 py-3 text-slate-700">{d.rejectedCount}{d.maxRejects != null && ` / ${d.maxRejects}`}</td>
                  <td className="px-3 py-3 font-bold text-slate-900">{inr(d.amount)}</td>
                  <td className="whitespace-nowrap px-3 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS[d.status][1]}`}>{STATUS[d.status][0]}</span><div className="mt-1 text-xs text-slate-600">{noteOf(d)}</div></td>
                  <td className="px-3 py-3 text-right">
                    {d.status === "completed" && (
                      <button type="button" disabled={Boolean(paying)} onClick={() => pay(d)} className="whitespace-nowrap rounded-lg bg-green-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-60">
                        {paying === d.id ? "Adding..." : "Add to wallet"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {days.length === 0 && <tr><td colSpan={10} className="px-3 py-10 text-center text-slate-600">{data ? "No riders here." : "Loading..."}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
