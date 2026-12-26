import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { Check, ImagePlus, Loader2, X } from "lucide-react"
import { toast } from "sonner"
import { restaurantAPI, uploadAPI } from "@food/api"
import RestaurantSubPageShell from "@food/components/restaurant/panel/RestaurantSubPageShell"
import OutletTimingsEditor from "@food/components/admin/OutletTimingsEditor"
import { DAY_NAMES, getDefaultDays } from "@food/utils/outletTimingsUtils"
import { RESTAURANT_BASE } from "@food/utils/restaurantNavConfig"

const upload = async (file, folder) => {
  const res = await uploadAPI.uploadMedia(file, { folder })
  const d = res?.data?.data || res?.data
  return d.url
}
const toMinutes = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ""))
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}
const SHARED = ["Owner & phone login", "Address & zone", "Documents & bank", "Cuisines", "Preparation time", "Veg / non-veg type"]

const Card = ({ title, hint, children }) => (
  <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
    <h2 className="text-base font-bold text-gray-900">{title}</h2>
    {hint && <p className="mb-4 mt-0.5 text-xs text-gray-500">{hint}</p>}
    {!hint && <div className="mb-3" />}
    {children}
  </section>
)

/** Owner adds another outlet: name, pictures and hours; the rest is copied from the main restaurant. Goes to admin approval. */
export default function AddOutlet() {
  const navigate = useNavigate()
  const { id: editId } = useParams() // set when fixing a rejected / pending outlet
  const [rejection, setRejection] = useState("")
  const [name, setName] = useState("")
  const [profile, setProfile] = useState(null)
  const [menuImages, setMenuImages] = useState([])
  const [timings, setTimings] = useState(getDefaultDays())
  const [busy, setBusy] = useState(false)
  const preview = (f) => (f instanceof File ? URL.createObjectURL(f) : f)

  useEffect(() => {
    if (!editId) return
    restaurantAPI.getOutletForEdit(editId).then((res) => {
      const d = res?.data?.data || {}
      setName(d.restaurantName || "")
      setProfile(d.profileImage || null)
      setMenuImages(d.menuImages || [])
      if (d.outletTimings) setTimings(d.outletTimings)
      setRejection(d.rejectionReason || "")
    }).catch(() => toast.error("Could not load the outlet"))
  }, [editId])

  const uploadIfNew = (f, folder) => (f instanceof File ? upload(f, folder) : f)

  const submit = async () => {
    if (!name.trim()) return toast.error("Outlet name is required")
    if (!profile) return toast.error("Profile image is required")
    if (!menuImages.length) return toast.error("At least one menu image is required")
    for (const day of DAY_NAMES) {
      const s = timings?.[day]
      if (s?.isOpen === false) continue
      const o = toMinutes(s?.openingTime), c = toMinutes(s?.closingTime)
      if (o === null || c === null) return toast.error(`${day}: opening and closing time are required`)
      if (o === c || c < o) return toast.error(`${day}: closing time must be after opening time`)
    }
    setBusy(true)
    try {
      const body = {
        restaurantName: name.trim(),
        profileImage: await uploadIfNew(profile, "appzeto/restaurant/profile"),
        menuImages: await Promise.all(menuImages.map((f) => uploadIfNew(f, "appzeto/restaurant/menu"))),
        outletTimings: timings,
      }
      if (editId) await restaurantAPI.resubmitOutlet(editId, body)
      else await restaurantAPI.addOutlet(body)
      toast.success("Outlet sent for admin approval")
      navigate(`${RESTAURANT_BASE}/manage-outlets`)
    } catch (e) {
      toast.error(e?.response?.data?.message || e?.message || "Could not add the outlet")
    } finally {
      setBusy(false)
    }
  }

  return (
    <RestaurantSubPageShell title={editId ? "Fix outlet" : "Add outlet"} subtitle="Another outlet of your restaurant" backTo={`${RESTAURANT_BASE}/manage-outlets`}>
      <div className="mx-auto max-w-3xl space-y-4 pb-24">
        {rejection && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
            <p className="text-sm font-bold text-red-700">Admin rejected this outlet</p>
            <p className="mt-0.5 text-sm text-red-600">{rejection}</p>
            <p className="mt-1 text-[11px] text-red-500">Change the name, pictures or hours below and submit again.</p>
          </div>
        )}
        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4">
          <p className="mb-2 text-xs font-bold text-indigo-800">Same as your restaurant (nothing to fill)</p>
          <div className="flex flex-wrap gap-1.5">
            {SHARED.map((s) => (
              <span key={s} className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700"><Check className="h-3 w-3" />{s}</span>
            ))}
          </div>
        </div>

        <Card title="Outlet name" hint="Customers see this name; it appears as its own restaurant.">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mava - Sector 5" className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
        </Card>

        <Card title="Photos" hint="This outlet's own profile picture and menu pictures.">
          <p className="mb-2 text-xs font-semibold text-gray-700">Profile image*</p>
          <div className="mb-5 flex items-center gap-4">
            <label className="flex h-24 w-24 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-gray-300 bg-gray-50">
              {profile ? <img src={preview(profile)} alt="Profile" className="h-full w-full object-cover" /> : <ImagePlus className="h-6 w-6 text-gray-400" />}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { if (e.target.files?.[0]) setProfile(e.target.files[0]); e.target.value = "" }} />
            </label>
            <p className="text-xs text-gray-500">{profile ? "Tap the picture to change it." : "Tap to upload."}</p>
          </div>
          <p className="mb-2 text-xs font-semibold text-gray-700">Menu images*</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {menuImages.map((f, i) => (
              <div key={i} className="relative aspect-[4/5] overflow-hidden rounded-xl bg-gray-100">
                <img src={preview(f)} alt={`Menu ${i + 1}`} className="h-full w-full object-cover" />
                <button type="button" onClick={() => setMenuImages((p) => p.filter((_, x) => x !== i))} className="absolute right-1.5 top-1.5 rounded-full bg-red-500 p-1 text-white"><X className="h-3 w-3" /></button>
              </div>
            ))}
            <label className="flex aspect-[4/5] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-gray-300 bg-gray-50 text-gray-500">
              <ImagePlus className="h-6 w-6" />
              <span className="text-[11px] font-medium">Add pictures</span>
              <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => { const files = Array.from(e.target.files || []); setMenuImages((p) => [...p, ...files]); e.target.value = "" }} />
            </label>
          </div>
        </Card>

        <Card title="Opening hours" hint="Days and open / close time of this outlet.">
          <OutletTimingsEditor value={timings} onChange={setTimings} />
        </Card>

        <p className="text-xs text-gray-500">After you submit, admin reviews this outlet. You will see its status in Manage outlets; once approved it appears in your outlet switcher and you can add its menu.</p>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur lg:left-[270px]">
        <div className="mx-auto flex max-w-3xl justify-end gap-2">
          <button onClick={() => navigate(`${RESTAURANT_BASE}/manage-outlets`)} disabled={busy} className="rounded-xl px-5 py-2.5 text-sm font-medium text-gray-700">Cancel</button>
          <button onClick={submit} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-gray-900 px-7 py-2.5 text-sm font-bold text-white disabled:opacity-40">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Submit for approval
          </button>
        </div>
      </div>
    </RestaurantSubPageShell>
  )
}
