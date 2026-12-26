import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, ImagePlus, Plus, Store, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { adminApi } from '../services/adminApi';

const times = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  return `${((h + 11) % 12) + 1}:${i % 2 ? '30' : '00'} ${h < 12 ? 'AM' : 'PM'}`;
});

const blank = (categories = []) => ({ key: Math.random().toString(36).slice(2), name: '', file: null, preview: '', open: '', close: '', picked: categories });

/** Admin adds one or more outlets to a seller: each has name, shop picture, hours and business categories. Owner, bank, documents, zone and location follow the main seller; they go live at once. */
export default function AddSellerOutlet() {
  const { mainId } = useParams();
  const navigate = useNavigate();
  const [mainName, setMainName] = useState('');
  const [mainCats, setMainCats] = useState([]);
  const [cards, setCards] = useState([]);
  const [list, setList] = useState([blank()]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    adminApi.getHomeTiles().then((res) => {
      const rows = res?.data?.results || res?.data?.result || [];
      setCards((Array.isArray(rows) ? rows : []).filter((c) => c.status === 'active'));
    }).catch(() => {});
    // The main seller's name and categories are the starting point of every new outlet.
    adminApi.getSellers().then((res) => {
      const items = res?.data?.result?.items || [];
      const main = items.find((s) => String(s._id || s.id) === String(mainId));
      if (!main) return;
      const cats = (main.businessCategoryIds || []).map(String);
      setMainName(main.shopName || '');
      setMainCats(cats);
      setList((l) => l.map((o) => (o.picked.length || o.name ? o : { ...o, picked: cats })));
    }).catch(() => {});
  }, [mainId]);

  const patch = (key, p) => setList((l) => l.map((o) => (o.key === key ? { ...o, ...p } : o)));
  const toggle = (o, id) => patch(o.key, { picked: o.picked.includes(id) ? o.picked.filter((x) => x !== id) : [...o.picked, id] });

  const submit = async (e) => {
    e.preventDefault();
    const filled = list.filter((o) => o.name.trim());
    if (!filled.length) return toast.error('Enter at least one outlet name');
    setSaving(true);
    const failed = [];
    for (const o of filled) {
      const fd = new FormData();
      fd.append('shopName', o.name.trim());
      if (o.open && o.close) fd.append('openingHours', `${o.open} - ${o.close}`);
      if (o.file) fd.append('shopImage', o.file);
      fd.append('businessCategoryIds', JSON.stringify(o.picked));
      try { await adminApi.addSellerOutlet(mainId, fd); }
      catch (err) { failed.push(o); toast.error(`${o.name}: ${err?.response?.data?.message || 'could not be added'}`); }
    }
    setSaving(false);
    if (!failed.length) {
      toast.success(filled.length > 1 ? `${filled.length} outlets added` : 'Outlet added');
      navigate('/admin/quick-commerce/sellers/active');
    } else {
      // keep only the ones that failed so they can be fixed and sent again
      setList(failed);
    }
  };

  const field = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none focus:border-green-500 focus:ring-2 focus:ring-green-500/15';

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-5 pb-10">
      <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm font-bold text-slate-600"><ArrowLeft className="h-4 w-4" /> Back</button>
      <div>
        <h1 className="flex items-center gap-2 text-xl font-black text-slate-900"><Store className="h-5 w-5 text-green-600" /> Add outlets{mainName ? ` to ${mainName}` : ''}</h1>
        <p className="mt-1 text-xs text-slate-500">Add one or many. Owner, bank, documents, zone and location are copied from the main seller. Outlets go live at once.</p>
      </div>

      {list.map((o, i) => (
        <div key={o.key} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-slate-900">Outlet {i + 1}</h2>
            {list.length > 1 && <button type="button" onClick={() => setList((l) => l.filter((x) => x.key !== o.key))} className="flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-bold text-red-600"><Trash2 className="h-3.5 w-3.5" /> Remove</button>}
          </div>
          <div className="grid gap-5 md:grid-cols-[1fr_200px]">
            <div className="space-y-4">
              <label className="block text-sm font-bold text-slate-700">Outlet name
                <input value={o.name} onChange={(e) => patch(o.key, { name: e.target.value })} placeholder="e.g. Fresh Mart - Vijay Nagar" className={`mt-1 ${field}`} />
              </label>
              <div>
                <div className="mb-1 text-sm font-bold text-slate-700">Opening hours <span className="font-medium text-slate-400">(empty = same as main)</span></div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={o.open} onChange={(e) => patch(o.key, { open: e.target.value })} className={field}><option value="">Opens</option>{times.map((t) => <option key={t}>{t}</option>)}</select>
                  <select value={o.close} onChange={(e) => patch(o.key, { close: e.target.value })} className={field}><option value="">Closes</option>{times.map((t) => <option key={t}>{t}</option>)}</select>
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
            <p className="mb-3 text-xs text-slate-500">Customers filter shops by these. Starts with the main seller's categories.</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {cards.map((card) => {
                const id = String(card._id);
                const on = o.picked.includes(id);
                return (
                  <button key={id} type="button" onClick={() => toggle(o, id)} className={`relative flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${on ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                    {card.imageUrl ? <img src={card.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-md bg-slate-100 object-cover" /> : <span className="h-9 w-9 shrink-0 rounded-md bg-slate-100" />}
                    <span className="min-w-0 text-sm font-medium text-slate-800">{card.label}</span>
                    {on && <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white"><Check className="h-3 w-3" /></span>}
                  </button>
                );
              })}
              {!cards.length && <p className="col-span-full text-xs text-slate-400">No active business categories yet.</p>}
            </div>
          </div>
        </div>
      ))}

      <button type="button" onClick={() => setList((l) => [...l, blank(mainCats)])} className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-green-400 py-3 text-sm font-black text-green-700 hover:bg-green-50"><Plus className="h-4 w-4" /> Add another outlet</button>
      <button disabled={saving} className="w-full rounded-xl bg-green-600 py-3 text-sm font-black text-white shadow-sm hover:bg-green-700 disabled:opacity-60">{saving ? 'Saving...' : list.length > 1 ? 'Add all outlets' : 'Add outlet'}</button>
    </form>
  );
}
