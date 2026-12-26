import React from 'react';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { uploadAPI } from '@food/api';

const label12 = (v) => {
  if (!v) return '';
  const [h, m] = v.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
const inp = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-green-500';

/** "Add seller": other outlets of the same owner and location. Each: name, shop picture, hours, business categories. */
export default function PlannedOutletsAdmin({ cards, value, onChange, defaultCats }) {
  const patch = (i, p) => onChange(value.map((o, k) => (k === i ? { ...o, ...p } : o)));
  const upload = async (i, file) => {
    if (!file) return;
    try {
      const res = await uploadAPI.uploadMedia(file, { folder: 'seller/admin-edit' });
      const url = (res?.data?.data || res?.data)?.url;
      if (!url) throw new Error('No file link returned');
      patch(i, { shopImage: url });
    } catch (e) {
      toast.error(`Upload failed: ${e?.response?.data?.message || e.message}`);
    }
  };
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div>
        <p className="text-sm font-bold text-slate-900">Other outlets (optional)</p>
        <p className="text-xs text-slate-500">Same owner and location. Each outlet gets its own name, picture, hours and business categories, and goes live at once.</p>
      </div>
      {value.map((o, i) => (
        <div key={i} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <div className="flex items-center gap-2">
            <input className={inp} placeholder={`Outlet ${i + 2} name`} value={o.shopName} onChange={(e) => patch(i, { shopName: e.target.value.replace(/[^A-Za-z0-9 &.,'()-]/g, '').replace(/^[^A-Za-z0-9]+/, '').slice(0, 80) })} />
            <button type="button" onClick={() => onChange(value.filter((_, k) => k !== i))} className="rounded-lg border border-red-200 p-2 text-red-600" aria-label="Remove outlet"><Trash2 className="h-4 w-4" /></button>
          </div>
          <div className="grid gap-3 md:grid-cols-[120px_1fr]">
            <label className="flex h-24 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white text-xs text-slate-500">
              {o.shopImage ? <img src={o.shopImage} alt="" className="h-full w-full object-cover" /> : <span className="flex flex-col items-center"><ImagePlus className="mb-1 h-5 w-5" />Shop picture</span>}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { upload(i, e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <div className="flex items-center gap-2">
              <input type="time" className={inp} value={o.open || ''} onChange={(e) => patch(i, { open: e.target.value, openingHours: e.target.value && o.close ? `${label12(e.target.value)} - ${label12(o.close)}` : '' })} />
              <span className="text-xs text-slate-400">to</span>
              <input type="time" className={inp} value={o.close || ''} onChange={(e) => patch(i, { close: e.target.value, openingHours: o.open && e.target.value ? `${label12(o.open)} - ${label12(e.target.value)}` : '' })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {cards.map((c) => {
              const cid = String(c._id);
              const on = o.businessCategoryIds.includes(cid);
              return (
                <button key={cid} type="button" onClick={() => patch(i, { businessCategoryIds: on ? o.businessCategoryIds.filter((x) => x !== cid) : [...o.businessCategoryIds, cid] })} className={`flex items-center gap-2 rounded-lg border p-1.5 text-left text-xs font-medium ${on ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                  {c.imageUrl ? <img src={c.imageUrl} alt="" className="h-7 w-7 rounded-md object-cover" /> : <span className="h-7 w-7 rounded-md bg-slate-100" />}
                  <span className="min-w-0 flex-1">{c.label}</span>
                  {on && <span className="text-emerald-600">✓</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { shopName: '', shopImage: '', open: '', close: '', openingHours: '', businessCategoryIds: [...(defaultCats || [])] }])} className="flex items-center gap-1 rounded-lg border border-green-300 px-3 py-2 text-xs font-black text-green-700"><Plus className="h-4 w-4" /> Add outlet</button>
    </div>
  );
}
