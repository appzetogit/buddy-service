import { useEffect, useState } from "react"
import { toast } from "sonner"
import apiClient from "@food/api/axios"
import { uploadAPI } from "@food/api"
import { isGstin } from "@food/utils/gst"

/**
 * Restaurant / seller panel: is GST charged on its items, and the form to add the GST number.
 * `url` = "/food/restaurant" or "/seller"; `goods` = "food" or "products".
 */
export default function GstCard({ url, module, goods }) {
  const cfg = { contextModule: module }
  const [item, setItem] = useState(null)
  const [number, setNumber] = useState("")
  const [file, setFile] = useState(null)
  const [saving, setSaving] = useState(false)

  const show = (res) => {
    const gst = (res?.data?.data?.items || []).find((i) => i.key === "gst")
    setItem(gst || null)
    setNumber(gst?.number || "")
  }
  useEffect(() => { apiClient.get(`${url}/verification`, cfg).then(show).catch(() => {}) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!item) return null
  const applied = isGstin(item.number)

  const save = async (e) => {
    e.preventDefault()
    if (!isGstin(number)) return toast.error("Enter a valid 15-character GST number")
    try {
      setSaving(true)
      let fileUrl = ""
      if (item.needsImage) {
        const uploaded = await uploadAPI.uploadMedia(file, { folder: "documents" })
        fileUrl = uploaded?.data?.data?.url || uploaded?.data?.url
        if (!fileUrl) throw new Error("Upload failed, please try again")
      }
      show(await apiClient.put(`${url}/verification/gst`, { number, url: fileUrl }, cfg))
      toast.success("GST number saved. New orders will have GST.")
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || "Could not save the GST number")
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mx-auto mb-6 max-w-5xl rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold text-slate-900">GST on your {goods}</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${applied ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>{applied ? "Applied" : "Not applied"}</span>
      </div>
      {applied ? (
        <p className="mt-1 text-sm text-slate-600">GST number: <b>{item.number}</b>. Customers pay GST on your {goods}. To change the number, contact admin.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-slate-600">{item.number ? `"${item.number}" is not a valid GST number` : "You have not added a GST number"}, so customers do not pay GST on your {goods}. If you have one, add it here: GST then applies to new orders.</p>
          <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-xs font-medium text-slate-600">
              GST number
              <input required maxLength={15} value={number} onChange={(e) => setNumber(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="22AAAAA0000A1Z5" className="mt-1 block w-52 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
            {item.needsImage && (
              <label className="text-xs font-medium text-slate-600">
                GST certificate (photo or PDF)
                <input required type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} className="mt-1 block text-sm" />
              </label>
            )}
            <button disabled={saving} className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save GST"}</button>
          </form>
        </>
      )}
    </section>
  )
}
