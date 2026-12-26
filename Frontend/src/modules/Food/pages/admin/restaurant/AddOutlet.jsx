import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { Building2, Loader2, Upload, X } from "lucide-react"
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
    <div className="min-h-screen bg-gray-100 p-4 sm:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center gap-3 rounded-md bg-white p-4">
          <Building2 className="h-5 w-5 text-blue-600" />
          <div>
            <p className="text-sm font-semibold text-black">Add outlet of {mainName}</p>
            <p className="text-[11px] text-gray-500">Owner, phone login, address, zone, documents, bank, cuisines and preparation time are taken from {mainName}. Enter only what is different for this outlet.</p>
          </div>
        </div>

        <section className="space-y-4 rounded-md bg-white p-4 sm:p-6">
          <div>
            <label className="text-xs text-gray-700">Outlet name*</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Customers will see this name" className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm" />
          </div>

          <div>
            <label className="text-xs text-gray-700">Outlet profile image*</label>
            <div className="mt-1 flex items-center gap-3">
              {profile && <img src={preview(profile)} alt="Profile" className="h-16 w-16 rounded-full object-cover" />}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-black bg-white px-3 py-1.5 text-xs font-medium">
                <Upload className="h-4 w-4" /> Upload
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { if (e.target.files?.[0]) setProfile(e.target.files[0]); e.target.value = "" }} />
              </label>
            </div>
          </div>

          <div>
            <label className="text-xs text-gray-700">Menu images*</label>
            <div className="mt-1">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-black bg-white px-3 py-1.5 text-xs font-medium">
                <Upload className="h-4 w-4" /> Choose files
                <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => { setMenuImages((p) => [...p, ...Array.from(e.target.files || [])]); e.target.value = "" }} />
              </label>
            </div>
            {menuImages.length > 0 && (
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {menuImages.map((f, i) => (
                  <div key={i} className="relative aspect-[4/5] overflow-hidden rounded-md bg-gray-100">
                    <img src={preview(f)} alt={`Menu ${i + 1}`} className="h-full w-full object-cover" />
                    <button type="button" onClick={() => setMenuImages((p) => p.filter((_, x) => x !== i))} className="absolute right-1 top-1 rounded-full bg-red-500 p-1 text-white"><X className="h-3 w-3" /></button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <OutletTimingsEditor value={timings} onChange={setTimings} />
        </section>

        <div className="flex justify-end gap-2">
          <button onClick={() => navigate("/admin/food/restaurants")} disabled={busy} className="rounded-md px-4 py-2 text-sm text-gray-700">Cancel</button>
          <button onClick={submit} disabled={busy || !main} className="inline-flex items-center gap-2 rounded-md bg-black px-6 py-2 text-sm text-white disabled:opacity-40">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Add outlet
          </button>
        </div>
      </div>
    </div>
  )
}
