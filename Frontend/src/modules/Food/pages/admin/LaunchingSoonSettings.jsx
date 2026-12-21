import { useEffect, useState } from "react"
import { Rocket } from "lucide-react"
import { adminAPI } from "@food/api"
import { toast } from "sonner"
import LaunchingSoon from "../../../../shared/components/LaunchingSoon"

const MODES = [
  { key: "off", label: "Off", hint: "The customer app works normally for everyone." },
  { key: "new_users", label: "New customers only", hint: "Customers who register from now on see the Launching Soon screen after they log in. Everyone who already has an account keeps using the app." },
  { key: "all_users", label: "All customers", hint: "Every customer, old and new, and visitors who are not logged in, see the Launching Soon screen." },
]

export default function LaunchingSoonSettings() {
  const [form, setForm] = useState({ mode: "off", title: "", message: "", launchDate: "" })
  const [saved, setSaved] = useState(null)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState(false)
  const [requests, setRequests] = useState({ items: [], total: 0 })
  const [busyId, setBusyId] = useState(null)

  useEffect(() => {
    adminAPI
      .getLaunchingSoonRequests({ limit: 200 })
      .then((res) => setRequests(res?.data?.data || { items: [], total: 0 }))
      .catch(() => toast.error("Could not load access requests"))
  }, [])

  useEffect(() => {
    adminAPI
      .getLaunchingSoon()
      .then((res) => {
        const d = res?.data?.data || {}
        setSaved(d)
        setForm({ mode: d.mode || "off", title: d.title || "", message: d.message || "", launchDate: d.launchDate || "" })
      })
      .catch(() => toast.error("Could not load the setting"))
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      const res = await adminAPI.saveLaunchingSoon(form)
      setSaved(res?.data?.data || null)
      toast.success(form.mode === "off" ? "Launching Soon is off for everyone" : "Saved. It reaches customers within a minute")
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not save")
    } finally {
      setSaving(false)
    }
  }

  const setAllowed = async (r, allowed) => {
    setBusyId(r._id)
    try {
      const res = await adminAPI.allowLaunchingSoonRequest(r._id, allowed)
      const allowedAt = res?.data?.data?.allowedAt || null
      setRequests((q) => ({ ...q, items: q.items.map((x) => (x._id === r._id ? { ...x, allowedAt } : x)) }))
      toast.success(allowed ? "Allowed. The app opens for this customer within a minute" : "Access removed")
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not save")
    } finally {
      setBusyId(null)
    }
  }

  const dirty = saved && (saved.mode !== form.mode || saved.title !== form.title || saved.message !== form.message || (saved.launchDate || "") !== form.launchDate)

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 lg:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900"><Rocket className="h-5 w-5" /> Launching Soon (customer app)</h1>
        <p className="mt-1 text-sm text-slate-500">Hold customers on a "Launching Soon" screen. Drivers, sellers and restaurants are never affected.</p>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        {MODES.map((m) => (
          <label key={m.key} className={`flex cursor-pointer gap-3 rounded-xl border p-3 transition ${form.mode === m.key ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:border-slate-300"}`}>
            <input type="radio" name="mode" className="mt-1" checked={form.mode === m.key} onChange={() => setForm((f) => ({ ...f, mode: m.key }))} />
            <span>
              <span className="block text-sm font-bold text-slate-900">{m.label}</span>
              <span className="block text-xs text-slate-500">{m.hint}</span>
            </span>
          </label>
        ))}
        {saved?.mode === "new_users" && saved.enabledAt && (
          <p className="text-xs text-slate-500">"New" means registered after {new Date(saved.enabledAt).toLocaleString()}. Switching to "New customers only" again moves this time to now.</p>
        )}
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <label className="block text-sm font-semibold text-slate-700">Title
          <input maxLength={80} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900" />
        </label>
        <label className="block text-sm font-semibold text-slate-700">Message
          <textarea maxLength={300} rows={3} value={form.message} onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900" />
        </label>
        <label className="block text-sm font-semibold text-slate-700">Launch date (optional)
          <input type="date" value={form.launchDate} onChange={(e) => setForm((f) => ({ ...f, launchDate: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900" />
          <span className="mt-1 block text-xs font-normal text-slate-500">Shown as "Coming soon on 1st January" with the days left. Leave empty to show no date; a past date is hidden.</span>
        </label>
      </div>

      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={save} disabled={saving || !dirty} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-40">
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setPreview(true)} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-slate-700">
          Preview screen
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold text-slate-900">Access requests ({requests.total})</h2>
        <p className="mb-3 text-xs text-slate-500">Customers who tapped "Request access" on the Launching Soon screen, newest first. "Allow" opens the app for that customer only and sends a notification.</p>
        {requests.items.length === 0 ? (
          <p className="text-sm text-slate-500">No requests yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Phone</th><th className="py-2 pr-3">Message</th><th className="py-2 pr-3">Requested</th><th className="py-2">Access</th></tr>
              </thead>
              <tbody>
                {requests.items.map((r) => (
                  <tr key={r._id} className="border-t border-slate-100 align-top">
                    <td className="py-2 pr-3 font-semibold text-slate-900">{r.name || "—"}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{r.phone || "—"}</td>
                    <td className="py-2 pr-3 text-slate-600">{r.note || "—"}</td>
                    <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{new Date(r.requestedAt).toLocaleString()}</td>
                    <td className="py-2 whitespace-nowrap">
                      {r.allowedAt ? (
                        <>
                          <span className="font-bold text-green-700">Allowed</span>
                          <button type="button" disabled={busyId === r._id} onClick={() => setAllowed(r, false)} className="ml-2 text-xs font-semibold text-slate-500 underline disabled:opacity-40">Undo</button>
                        </>
                      ) : (
                        <button type="button" disabled={busyId === r._id} onClick={() => setAllowed(r, true)} className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Allow</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {preview && (
        <div className="fixed inset-0 z-[100]">
          <LaunchingSoon title={form.title} message={form.message} launchDate={form.launchDate} />
          <button type="button" onClick={() => setPreview(false)} className="absolute right-4 top-4 rounded-full bg-black/40 px-4 py-2 text-sm font-bold text-white">Close preview</button>
        </div>
      )}
    </div>
  )
}
