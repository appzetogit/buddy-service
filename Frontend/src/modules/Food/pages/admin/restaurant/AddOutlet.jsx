import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { ArrowLeft, Building2, Check, ImagePlus, Loader2, X } from "lucide-react"
import { toast } from "sonner"
import { adminAPI, uploadAPI } from "@food/api"
import OutletTimingsEditor from "@food/components/admin/OutletTimingsEditor"
import { DAY_NAMES, getDefaultDays } from "@food/utils/outletTimingsUtils"
import { invalidateApprovedRestaurantsCache } from "@food/utils/adminRestaurantCache"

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
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <h2 className="text-base font-bold text-slate-900">{title}</h2>
    {hint && <p className="mb-4 mt-0.5 text-xs text-slate-500">{hint}</p>}
    {!hint && <div className="mb-3" />}
    {children}
  </section>
)

/** Another outlet of an existing restaurant: only name, pictures and hours are entered, the rest is the main restaurant's. */
export default function AddOutlet() {
  const { mainId } = useParams()
  const navigate = useNavigate()
  const [main, setMain] = useState(null)
  const [name, setName] = useState("")
  const [profile, setProfile] = useState(null)
  const [menuImages, setMenuImages] = useState([])
  const [timings, setTimings] = useState(getDefaultDays())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    adminAPI.getRestaurantById(mainId).then((res) => setMain(res?.data?.data?.restaurant || res?.data?.data || null)).catch(() => toast.error("Could not load the restaurant"))
  }, [mainId])

  const preview = (f) => (f instanceof File ? URL.createObjectURL(f) : f)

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
        profileImage: await upload(profile, "appzeto/restaurant/profile"),
        menuImages: await Promise.all(menuImages.map((f) => upload(f, "appzeto/restaurant/menu"))),
        outletTimings: timings,
      }
      await adminAPI.addOutletForRestaurant(mainId, body)
      invalidateApprovedRestaurantsCache()
      toast.success("Outlet added")
      navigate("/admin/food/restaurants")
    } catch (e) {
      toast.error(e?.response?.data?.message || e?.message || "Could not add the outlet")
    } finally {
      setBusy(false)
    }
  }

  const mainName = main?.restaurantName || "the restaurant"
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6 pb-28">
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex items-start gap-3">
          <button onClick={() => navigate("/admin/food/restaurants")} className="rounded-lg border border-slate-200 bg-white p-2 hover:bg-slate-50" title="Back">
            <ArrowLeft className="h-4 w-4 text-slate-700" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Add outlet</h1>
            <p className="flex items-center gap-1.5 text-sm text-slate-500"><Building2 className="h-4 w-4 text-indigo-600" /> Outlet of <b className="text-slate-800">{mainName}</b></p>
          </div>
        </div>

        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4">
          <p className="mb-2 text-xs font-bold text-indigo-800">Same as {mainName} (nothing to fill)</p>
          <div className="flex flex-wrap gap-1.5">
            {SHARED.map((s) => (
              <span key={s} className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700"><Check className="h-3 w-3" />{s}</span>
            ))}
          </div>
        </div>

        <Card title="Outlet name" hint="Customers see this name; it appears as its own restaurant card.">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mava - Sector 5" className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
        </Card>

        <Card title="Photos" hint="This outlet's own profile picture and menu pictures.">
          <p className="mb-2 text-xs font-semibold text-slate-700">Profile image*</p>
          <div className="mb-5 flex items-center gap-4">
            <label className="flex h-24 w-24 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-slate-300 bg-slate-50 hover:border-indigo-400">
              {profile ? <img src={preview(profile)} alt="Profile" className="h-full w-full object-cover" /> : <ImagePlus className="h-6 w-6 text-slate-400" />}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { if (e.target.files?.[0]) setProfile(e.target.files[0]); e.target.value = "" }} />
            </label>
            <p className="text-xs text-slate-500">{profile ? "Click the picture to change it." : "Click to upload."}</p>
          </div>

          <p className="mb-2 text-xs font-semibold text-slate-700">Menu images*</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {menuImages.map((f, i) => (
              <div key={i} className="relative aspect-[4/5] overflow-hidden rounded-xl bg-slate-100">
                <img src={preview(f)} alt={`Menu ${i + 1}`} className="h-full w-full object-cover" />
                <button type="button" onClick={() => setMenuImages((p) => p.filter((_, x) => x !== i))} className="absolute right-1.5 top-1.5 rounded-full bg-red-500 p-1 text-white"><X className="h-3 w-3" /></button>
              </div>
            ))}
            <label className="flex aspect-[4/5] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-slate-500 hover:border-indigo-400">
              <ImagePlus className="h-6 w-6" />
              <span className="text-[11px] font-medium">Add pictures</span>
              <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => { const files = Array.from(e.target.files || []); setMenuImages((p) => [...p, ...files]); e.target.value = "" }} />
            </label>
          </div>
        </Card>

        <Card title="Opening hours" hint="Set the days and the open / close time of this outlet.">
          <OutletTimingsEditor value={timings} onChange={setTimings} />
        </Card>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl justify-end gap-2">
          <button onClick={() => navigate("/admin/food/restaurants")} disabled={busy} className="rounded-xl px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100">Cancel</button>
          <button onClick={submit} disabled={busy || !main} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-7 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-40">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Add outlet
          </button>
        </div>
      </div>
    </div>
  )
}
