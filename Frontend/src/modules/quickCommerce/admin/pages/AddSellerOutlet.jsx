import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, ImagePlus, Store } from 'lucide-react';
import { toast } from 'sonner';
import { adminApi } from '../services/adminApi';

const times = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  return `${((h + 11) % 12) + 1}:${i % 2 ? '30' : '00'} ${h < 12 ? 'AM' : 'PM'}`;
});

/** Admin adds an outlet to a seller: name, shop picture, hours and business categories. Owner, bank, documents, zone and location follow the main seller; it goes live at once. */
export default function AddSellerOutlet() {
  const { mainId } = useParams();
  const navigate = useNavigate();
  const [mainName, setMainName] = useState('');
  const [name, setName] = useState('');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [open, setOpen] = useState('');
  const [close, setClose] = useState('');
  const [cards, setCards] = useState([]);
  const [picked, setPicked] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    adminApi.getHomeTiles().then((res) => {
      const list = res?.data?.results || res?.data?.result || [];
      setCards((Array.isArray(list) ? list : []).filter((c) => c.status === 'active'));
    }).catch(() => {});
    // The main seller's name and categories are the starting point.
    adminApi.getSellers().then((res) => {
      const items = res?.data?.result?.items || [];
      const main = items.find((s) => String(s._id || s.id) === String(mainId));
      if (main) { setMainName(main.shopName || ''); setPicked((main.businessCategoryIds || []).map(String)); }
    }).catch(() => {});
  }, [mainId]);

  const sorted = useMemo(() => cards, [cards]);
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return toast.error('Enter the outlet name');
    const fd = new FormData();
    fd.append('shopName', name.trim());
    if (open && close) fd.append('openingHours', `${open} - ${close}`);
    if (file) fd.append('shopImage', file);
    fd.append('businessCategoryIds', JSON.stringify(picked));
    setSaving(true);
    try {
      await adminApi.addSellerOutlet(mainId, fd);
      toast.success('Outlet added');
      navigate('/admin/quick-commerce/sellers/active');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not add the outlet');
    } finally {
      setSaving(false);
    }
  };

  const field = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none focus:border-green-500 focus:ring-2 focus:ring-green-500/15';

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-5 pb-10">
      <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm font-bold text-slate-600"><ArrowLeft className="h-4 w-4" /> Back</button>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="flex items-center gap-2 text-xl font-black text-slate-900"><Store className="h-5 w-5 text-green-600" /> Add outlet{mainName ? ` to ${mainName}` : ''}</h1>
        <p className="mt-1 text-xs text-slate-500">Owner, bank, documents, zone and location are copied from the main seller. The outlet goes live at once.</p>

        <div className="mt-5 grid gap-5 md:grid-cols-[1fr_200px]">
          <div className="space-y-4">
            <label className="block text-sm font-bold text-slate-700">Outlet name
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fresh Mart - Vijay Nagar" className={`mt-1 ${field}`} />
            </label>
            <div>
              <div className="mb-1 text-sm font-bold text-slate-700">Opening hours <span className="font-medium text-slate-400">(empty = same as main)</span></div>
              <div className="grid grid-cols-2 gap-2">
                <select value={open} onChange={(e) => setOpen(e.target.value)} className={field}><option value="">Opens</option>{times.map((t) => <option key={t}>{t}</option>)}</select>
                <select value={close} onChange={(e) => setClose(e.target.value)} className={field}><option value="">Closes</option>{times.map((t) => <option key={t}>{t}</option>)}</select>
              </div>
            </div>
          </div>
          <div>
            <div className="mb-1 text-sm font-bold text-slate-700">Shop picture</div>
            <label className="flex h-40 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:border-green-400">
              {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : <span className="flex flex-col items-center px-2 text-center text-xs text-slate-500"><ImagePlus className="mb-1 h-6 w-6" />Tap to add<br />(optional)</span>}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setPreview(URL.createObjectURL(f)); } }} />
            </label>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-black text-slate-900">Business categories of this outlet</h2>
        <p className="mb-3 text-xs text-slate-500">The cards made in Fast Fav &amp; More. Customers filter shops by these. Starts with the main seller's categories.</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {sorted.map((card) => {
            const id = String(card._id);
            const on = picked.includes(id);
            return (
              <button key={id} type="button" onClick={() => toggle(id)} className={`relative flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${on ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                {card.imageUrl ? <img src={card.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-md bg-slate-100 object-cover" /> : <span className="h-9 w-9 shrink-0 rounded-md bg-slate-100" />}
                <span className="min-w-0 text-sm font-medium text-slate-800">{card.label}</span>
                {on && <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white"><Check className="h-3 w-3" /></span>}
              </button>
            );
          })}
          {!sorted.length && <p className="col-span-full text-xs text-slate-400">No active business categories yet.</p>}
        </div>
      </div>

      <button disabled={saving} className="w-full rounded-xl bg-green-600 py-3 text-sm font-black text-white shadow-sm hover:bg-green-700 disabled:opacity-60">{saving ? 'Saving...' : 'Add outlet'}</button>
    </form>
  );
}
