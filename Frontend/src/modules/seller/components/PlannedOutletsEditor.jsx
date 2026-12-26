import { useState } from "react";
import { ImagePlus, Plus, Trash2 } from "lucide-react";
import BusinessCategoriesCard from "./BusinessCategoriesCard";
import { readPlanned, writePlanned } from "../utils/plannedOutlets";
import { timeOptions } from "../utils/openingHours";

/** Onboarding: other outlets of the same owner and location. Each has its own name, shop picture, hours and business categories. */
export default function PlannedOutletsEditor() {
  const [list, setList] = useState(() => readPlanned());
  const update = (next) => { setList(next); writePlanned(next); };
  const patch = (i, p) => update(list.map((o, k) => (k === i ? { ...o, ...p } : o)));

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3">
      <div>
        <p className="text-sm font-bold text-slate-700">Other outlets (optional)</p>
        <p className="text-xs text-slate-500">Same owner and location. For each outlet add its name, shop picture, opening hours and business categories. They are created when admin approves this store.</p>
      </div>
      {list.map((o, i) => (
        <div key={i} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <div className="flex items-center gap-2">
            <input value={o.shopName || ""} onChange={(e) => patch(i, { shopName: e.target.value })} placeholder={`Outlet ${i + 2} name`} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            <button type="button" onClick={() => update(list.filter((_, k) => k !== i))} className="rounded-lg border border-red-200 p-2 text-red-600" aria-label="Remove outlet"><Trash2 className="h-4 w-4" /></button>
          </div>
          <label className="flex h-24 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white text-xs text-slate-500">
            {o.preview ? <img src={o.preview} alt="" className="h-full w-full object-cover" /> : <span className="flex flex-col items-center"><ImagePlus className="mb-1 h-5 w-5" />Shop picture</span>}
            <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) patch(i, { file: f, preview: URL.createObjectURL(f) }); }} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            {[["Opens", "openingTime"], ["Closes", "closingTime"]].map(([label, key]) => (
              <select key={key} value={o[key] || ""} onChange={(e) => patch(i, { [key]: e.target.value })} className="rounded-lg border border-slate-200 px-2 py-2 text-sm">
                <option value="">{label}</option>
                {timeOptions.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            ))}
          </div>
          <div>
            <p className="mb-1 text-xs font-bold text-slate-600">Business categories of this outlet</p>
            <BusinessCategoriesCard mode="onboarding" value={o.categoryIds || []} onChange={(ids) => patch(i, { categoryIds: ids })} />
          </div>
        </div>
      ))}
      <button type="button" onClick={() => update([...list, { shopName: "" }])} className="flex items-center gap-1 rounded-lg border border-green-300 px-3 py-2 text-xs font-black text-green-700"><Plus className="h-4 w-4" /> Add outlet</button>
    </div>
  );
}
