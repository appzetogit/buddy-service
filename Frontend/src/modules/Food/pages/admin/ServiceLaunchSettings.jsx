import { useEffect, useState } from "react"
import { adminAPI } from "@food/api"
import { toast } from "sonner"
import ServiceComingSoon from "@/shared/components/ServiceComingSoon"
import { CUSTOMER_SERVICES } from "@/shared/utils/serviceLaunch"

const field = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-green-600"

function ServiceCard({ service, saved, onSaved, onPreview }) {
  const [form, setForm] = useState(saved)
  const [saving, setSaving] = useState(false)

  const save = async (next) => {
    setSaving(true)
    try {
      const res = await adminAPI.saveServiceLaunch(service.key, next)
      const all = res.data.data.services
      setForm(all[service.key])
      onSaved(all)
      toast.success(next.comingSoon ? `${service.label} shows "coming soon". It reaches customers within a minute` : `${service.label} is open for customers`)
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not save")
    } finally {
      setSaving(false)
    }
  }
  const flip = (comingSoon) => {
    if (comingSoon === saved.comingSoon) return
    if (comingSoon && !window.confirm(`Customers will not be able to place new ${service.label} orders until you open it again. Continue?`)) return
    save({ ...form, comingSoon })
  }
  const dirty = ["title", "message", "launchDate"].some((k) => form[k] !== saved[k])

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-slate-900">{service.label}</h3>
        <div className="flex gap-2">
          {[[false, "Open"], [true, "Coming soon"]].map(([value, label]) => (
            <button
              key={label}
              type="button"
              disabled={saving}
              aria-pressed={saved.comingSoon === value}
              onClick={() => flip(value)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-bold disabled:opacity-60 ${saved.comingSoon === value ? (value ? "border-amber-700 bg-amber-700 text-white" : "border-green-700 bg-green-700 text-white") : "border-slate-300 bg-white text-slate-700"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <label className="block text-sm font-semibold text-slate-700">
        Title
        <input maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={field} />
      </label>
      <label className="block text-sm font-semibold text-slate-700">
        Message
        <textarea maxLength={300} rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className={field} />
      </label>
      <label className="block text-sm font-semibold text-slate-700">
        Launch date (optional)
        <input type="date" value={form.launchDate} onChange={(e) => setForm({ ...form, launchDate: e.target.value })} className={field} />
      </label>
      <div className="flex gap-2">
        <button type="button" disabled={saving || !dirty} onClick={() => save({ ...form, comingSoon: saved.comingSoon })} className="rounded-lg bg-green-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          {saving ? "Saving..." : "Save text"}
        </button>
        <button type="button" onClick={() => onPreview(service, form)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700">Preview</button>
      </div>
    </div>
  )
}

/** Hold one service on "coming soon" while customers keep using the others. */
export default function ServiceLaunchSettings() {
  const [services, setServices] = useState(null)
  const [preview, setPreview] = useState(null)

  useEffect(() => {
    adminAPI.getServiceLaunch()
      .then((res) => setServices(res.data.data.services))
      .catch(() => toast.error("Could not load the services"))
  }, [])

  return (
    <div className="p-4 lg:p-6">
      <h1 className="text-xl font-bold text-slate-900">Service Coming Soon</h1>
      <p className="mt-1 max-w-4xl text-sm text-slate-600">Customers use the app as usual. A customer who opens a "coming soon" service sees your message and the services that are open. New orders for it are refused. Orders already running are not affected. The date is only shown: the service opens when you press Open.</p>
      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
        {services
          ? CUSTOMER_SERVICES.map((s) => (
            <ServiceCard key={s.key} service={s} saved={services[s.key]} onSaved={setServices} onPreview={(service, form) => setPreview({ service, services: { ...services, [service.key]: form } })} />
          ))
          : <p className="text-sm text-slate-600">Loading...</p>}
      </div>
      {preview && (
        <div className="fixed inset-0 z-[100] overflow-y-auto">
          {/* Links of the preview must not take the admin to the customer site */}
          <div inert><ServiceComingSoon {...preview} /></div>
          <button type="button" onClick={() => setPreview(null)} className="fixed right-4 top-4 z-10 rounded-full bg-black/60 px-4 py-2 text-sm font-bold text-white">Close preview</button>
        </div>
      )}
    </div>
  )
}
