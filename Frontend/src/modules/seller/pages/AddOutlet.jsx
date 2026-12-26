import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, ImagePlus, Plus, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { sellerApi } from "../services/sellerApi";
import { buildOpeningHoursLabel, parseOpeningHours, timeOptions } from "../utils/openingHours";

const blank = (picked = []) => ({ key: Math.random().toString(36).slice(2), name: "", file: null, preview: "", openingTime: "", closingTime: "", picked });

const field = "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none focus:border-green-500 focus:ring-2 focus:ring-green-500/15";

/** Add one or many outlets (or fix a rejected one). Each outlet: name, shop picture, hours, business categories. The rest follows the main store. */
export default function AddOutlet() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const [cards, setCards] = useState([]);
  const [defaults, setDefaults] = useState([]);
  const [list, setList] = useState([blank()]);
  const [rejection, setRejection] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    sellerApi.getBusinessCategories().then((res) => {
      const d = res?.data?.result || {};
      const ids = (d.selectedIds || []).map(String);
      setCards(Array.isArray(d.available) ? d.available : []);
      setDefaults(ids);
      if (!editing) setList((l) => l.map((o) => (o.picked.length || o.name ? o : { ...o, picked: ids })));
    }).catch(() => {});
  }, [editing]);

  useEffect(() => {
    if (!editing) return;
    sellerApi.getOutletForEdit(id).then((res) => {
      const d = res?.data?.result || {};
      const t = parseOpeningHours(d.openingHours);
      setList([{ ...blank((d.businessCategoryIds || []).map(String)), name: d.shopName || "", preview: d.shopImage || "", openingTime: t.openingTime, closingTime: t.closingTime }]);
      setRejection(d.rejectionReason || "");
    }).catch(() => toast.error("Could not load this outlet"));
  }, [editing, id]);

  const patch = (key, p) => setList((l) => l.map((o) => (o.key === key ? { ...o, ...p } : o)));
  const toggle = (o, cid) => patch(o.key, { picked: o.picked.includes(cid) ? o.picked.filter((x) => x !== cid) : [...o.picked, cid] });

  const body = (o) => {
    const fd = new FormData();
    fd.append("shopName", o.name.trim());
    const hours = buildOpeningHoursLabel(o.openingTime, o.closingTime);
    if (hours) fd.append("openingHours", hours);
    if (o.file) fd.append("shopImage", o.file);
    fd.append("businessCategoryIds", JSON.stringify(o.picked));
    return fd;
  };

  const submit = async (e) => {
    e.preventDefault();
    const filled = list.filter((o) => o.name.trim());
    if (!filled.length) return toast.error("Enter the outlet name");
    setSaving(true);
    const failed = [];
    for (const o of filled) {
      try {
        if (editing) await sellerApi.resubmitOutlet(id, body(o));
        else await sellerApi.addOutlet(body(o));
      } catch (err) {
        failed.push(o);
        toast.error(`${o.name}: ${err?.response?.data?.message || "could not be saved"}`);
      }
    }
    setSaving(false);
    if (!failed.length) {
      toast.success(filled.length > 1 ? `${filled.length} outlets sent to admin for approval` : "Sent to admin for approval");
      navigate("/seller/outlets", { replace: true });
    } else {
      setList(failed); // keep only the ones that failed, so they can be fixed and sent again
    }
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-5 p-4 pb-12">
      <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm font-bold text-slate-600"><ArrowLeft className="h-4 w-4" /> Back</button>
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-black text-slate-900"><Store className="h-6 w-6 text-green-600" /> {editing ? "Fix outlet and send again" : "Add outlets"}</h1>
        <p className="mt-1 text-sm text-slate-500">{editing ? "Change only what admin asked for." : "Add one or many outlets."} Owner, bank, documents, zone and location are the same as your main store. Admin approves an outlet before it goes live.</p>
      </div>
      {rejection && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><b>Admin rejected this outlet:</b> {rejection}</div>}

      {list.map((o, i) => (
        <div key={o.key} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-slate-900">{editing ? "Outlet" : `Outlet ${i + 1}`}</h2>
            {!editing && list.length > 1 && (
              <button type="button" onClick={() => setList((l) => l.filter((x) => x.key !== o.key))} className="flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-bold text-red-600"><Trash2 className="h-3.5 w-3.5" /> Remove</button>
            )}
          </div>

          <div className="grid gap-5 md:grid-cols-[1fr_190px]">
            <div className="space-y-4">
              <label className="block text-sm font-bold text-slate-700">Outlet name
                <input value={o.name} onChange={(e) => patch(o.key, { name: e.target.value })} placeholder="e.g. Fresh Mart - Vijay Nagar" className={`mt-1 ${field}`} />
              </label>
              <div>
                <div className="mb-1 text-sm font-bold text-slate-700">Opening hours <span className="font-medium text-slate-400">(empty = same as main store)</span></div>
                <div className="grid grid-cols-2 gap-2">
                  {[["Opens", "openingTime"], ["Closes", "closingTime"]].map(([label, key]) => (
                    <select key={key} value={o[key]} onChange={(e) => patch(o.key, { [key]: e.target.value })} className={field}>
                      <option value="">{label}</option>
                      {timeOptions.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <div className="mb-1 text-sm font-bold text-slate-700">Shop picture</div>
              <label className="flex h-36 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:border-green-400">
                {o.preview ? <img src={o.preview} alt="" className="h-full w-full object-cover" /> : <span className="flex flex-col items-center px-2 text-center text-xs text-slate-500"><ImagePlus className="mb-1 h-6 w-6" />Tap to add<br />(optional)</span>}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) patch(o.key, { file: f, preview: URL.createObjectURL(f) }); }} />
              </label>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-black text-slate-900">Business categories of this outlet</h3>
            <p className="mb-3 text-xs text-slate-500">Customers filter shops by these. Starts with your main store's categories.</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {cards.map((c) => {
                const cid = String(c.id || c._id);
                const on = o.picked.includes(cid);
                return (
                  <button key={cid} type="button" onClick={() => toggle(o, cid)} className={`relative flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${on ? "border-emerald-600 bg-emerald-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
                    {c.imageUrl ? <img src={c.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-md bg-slate-100 object-cover" /> : <span className="h-9 w-9 shrink-0 rounded-md bg-slate-100" />}
                    <span className="min-w-0 text-xs font-semibold text-slate-800">{c.label}</span>
                    {on && <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white"><Check className="h-3 w-3" /></span>}
                  </button>
                );
              })}
              {!cards.length && <p className="col-span-full text-xs text-slate-400">No business categories available yet.</p>}
            </div>
          </div>
        </div>
      ))}

      {!editing && (
        <button type="button" onClick={() => setList((l) => [...l, blank(defaults)])} className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-green-400 py-3 text-sm font-black text-green-700 hover:bg-green-50"><Plus className="h-4 w-4" /> Add another outlet</button>
      )}
      <button disabled={saving} className="w-full rounded-xl bg-green-600 py-3 text-sm font-black text-white shadow-sm hover:bg-green-700 disabled:opacity-60">
        {saving ? "Saving..." : editing ? "Send for approval again" : list.length > 1 ? "Send all for approval" : "Send for approval"}
      </button>
    </form>
  );
}
