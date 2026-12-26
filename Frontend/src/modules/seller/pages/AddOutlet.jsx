import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ImagePlus } from "lucide-react";
import { toast } from "sonner";
import { sellerApi } from "../services/sellerApi";
import BusinessCategoriesCard from "../components/BusinessCategoriesCard";
import { buildOpeningHoursLabel, parseOpeningHours, timeOptions } from "../utils/openingHours";

/** Add an outlet (or fix a rejected one). Only name, shop picture, hours and business categories are asked; the rest follows the main store. */
export default function AddOutlet() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [openingTime, setOpeningTime] = useState("");
  const [closingTime, setClosingTime] = useState("");
  const [categoryIds, setCategoryIds] = useState([]);
  const [rejection, setRejection] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) return;
    sellerApi.getOutletForEdit(id).then((res) => {
      const d = res?.data?.result || {};
      setName(d.shopName || "");
      setPreview(d.shopImage || "");
      const t = parseOpeningHours(d.openingHours);
      setOpeningTime(t.openingTime);
      setClosingTime(t.closingTime);
      setCategoryIds(d.businessCategoryIds || []);
      setRejection(d.rejectionReason || "");
    }).catch(() => toast.error("Could not load this outlet"));
  }, [editing, id]);

  const pickFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return toast.error("Enter the outlet name");
    const fd = new FormData();
    fd.append("shopName", name.trim());
    const hours = buildOpeningHoursLabel(openingTime, closingTime);
    if (hours) fd.append("openingHours", hours);
    if (file) fd.append("shopImage", file);
    fd.append("businessCategoryIds", JSON.stringify(categoryIds));
    setSaving(true);
    try {
      if (editing) await sellerApi.resubmitOutlet(id, fd);
      else await sellerApi.addOutlet(fd);
      toast.success("Sent to admin for approval");
      navigate("/seller/outlets", { replace: true });
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not save the outlet");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-4 p-4">
      <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm font-bold text-slate-600"><ArrowLeft className="h-4 w-4" /> Back</button>
      <h1 className="text-xl font-black text-slate-900">{editing ? "Fix outlet and send again" : "Add outlet"}</h1>
      {rejection && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><b>Admin rejected this outlet:</b> {rejection}</div>}
      <p className="text-xs text-slate-500">Owner, bank, documents, zone and location are the same as your main store. Admin approves the outlet before it goes live.</p>

      <label className="block text-sm font-bold text-slate-700">Outlet name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fresh Mart - Vijay Nagar" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium outline-none focus:border-green-500" />
      </label>

      <div>
        <div className="mb-1 text-sm font-bold text-slate-700">Shop picture</div>
        <label className="flex h-36 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50">
          {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : <span className="flex flex-col items-center text-xs text-slate-500"><ImagePlus className="mb-1 h-6 w-6" />Tap to add (optional, main store's picture is used otherwise)</span>}
          <input type="file" accept="image/*" className="hidden" onChange={pickFile} />
        </label>
      </div>

      <div>
        <div className="mb-1 text-sm font-bold text-slate-700">Opening hours</div>
        <div className="grid grid-cols-2 gap-2">
          {[["Opens", openingTime, setOpeningTime], ["Closes", closingTime, setClosingTime]].map(([label, val, set]) => (
            <select key={label} value={val} onChange={(e) => set(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <option value="">{label}</option>
              {timeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-slate-500">Left empty = same hours as the main store.</p>
      </div>

      <div>
        <div className="mb-1 text-sm font-bold text-slate-700">Business categories of this outlet</div>
        <p className="mb-2 text-[11px] text-slate-500">Customers filter shops by these. Each outlet has its own.</p>
        <BusinessCategoriesCard mode="onboarding" value={categoryIds} onChange={setCategoryIds} />
      </div>

      <button disabled={saving} className="w-full rounded-xl bg-green-600 py-3 text-sm font-black text-white disabled:opacity-60">{saving ? "Saving..." : editing ? "Send for approval again" : "Send for approval"}</button>
    </form>
  );
}
