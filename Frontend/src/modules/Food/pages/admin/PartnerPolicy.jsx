import { useCallback, useEffect, useState } from "react"
import { adminAPI } from "@food/api"
import { toast } from "sonner"
import { VENDOR_POLICY_TEMPLATE } from "./partnerPolicyTemplate"

const TABS = [
  { key: "restaurant", label: "Restaurant" },
  { key: "seller", label: "Seller (Marketplace)" },
]
const EMPTY = { title: "", content: "", checkboxText: "", buttonText: "", isActive: false, version: 0 }
const errorOf = (e, fallback) => e?.response?.data?.message || e?.message || fallback

export default function PartnerPolicy() {
  const [audience, setAudience] = useState("restaurant")
  const [form, setForm] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      setLoading(true)
      const res = await adminAPI.getPartnerPolicy(audience)
      setForm({ ...EMPTY, ...(res?.data?.data || {}) })
    } catch (e) {
      toast.error(errorOf(e, "Failed to load policy"))
    } finally {
      setLoading(false)
    }
  }, [audience])
  useEffect(() => {
    load()
  }, [load])

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }))

  const save = async () => {
    try {
      setSaving(true)
      const res = await adminAPI.savePartnerPolicy(audience, form)
      setForm({ ...EMPTY, ...(res?.data?.data || {}) })
      toast.success("Policy saved")
    } catch (e) {
      toast.error(errorOf(e, "Failed to save policy"))
    } finally {
      setSaving(false)
    }
  }

  const input = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Partner Policy</h1>
        <p className="text-sm text-slate-500">
          Shown as the last step when a restaurant or seller registers. They must read it and tick the box before they can submit.
        </p>
      </div>

      <div className="flex gap-2">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => setAudience(t.key)}
            className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${audience === t.key ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800">
            <input type="checkbox" checked={form.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
            Policy is ON (partners must accept it to submit onboarding)
          </label>
          <p className="text-xs text-slate-500">
            Version {form.version || 0}. The version goes up whenever you change the wording, and each partner's acceptance records the version.
            Turn it off to let partners submit without this step.
          </p>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Title</label>
            <input className={input} value={form.title} onChange={(e) => set({ title: e.target.value })} />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600">Policy text</label>
              <button type="button" className="text-xs font-semibold text-blue-600"
                onClick={() => (!form.content || window.confirm("Replace the current text with the SooperBuddy vendor terms?")) && set(VENDOR_POLICY_TEMPLATE)}>
                Fill SooperBuddy vendor terms
              </button>
            </div>
            <textarea className={`${input} h-80 font-mono`} value={form.content} onChange={(e) => set({ content: e.target.value })} placeholder="Write the rules partners must accept. Line breaks are kept." />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Checkbox text</label>
            <input className={input} value={form.checkboxText} onChange={(e) => set({ checkboxText: e.target.value })} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Button text</label>
            <input className={input} value={form.buttonText} onChange={(e) => set({ buttonText: e.target.value })} />
          </div>

          <button type="button" onClick={save} disabled={saving} className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">
            {saving ? "Saving…" : "Save policy"}
          </button>
        </div>
      )}
    </div>
  )
}
