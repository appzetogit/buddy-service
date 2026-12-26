import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { adminApi } from '../services/adminApi';

const times = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  const label = `${((h + 11) % 12) + 1}:${i % 2 ? '30' : '00'} ${h < 12 ? 'AM' : 'PM'}`;
  return label;
});

/** Admin adds an outlet to a seller: name, shop picture, hours. Owner, bank, documents, zone and location follow the main seller; it goes live at once. */
export default function AddSellerOutlet() {
  const { mainId } = useParams();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [file, setFile] = useState(null);
  const [open, setOpen] = useState('');
  const [close, setClose] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return toast.error('Enter the outlet name');
    const fd = new FormData();
    fd.append('shopName', name.trim());
    if (open && close) fd.append('openingHours', `${open} - ${close}`);
    if (file) fd.append('shopImage', file);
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

  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-4 rounded-2xl bg-white p-5 shadow-sm">
      <h1 className="text-xl font-black text-slate-900">Add outlet</h1>
      <p className="text-xs text-slate-500">Owner, bank, documents, zone and location are copied from the main seller. Set the outlet's business categories afterwards from its Edit.</p>
      <label className="block text-sm font-bold text-slate-700">Outlet name
        <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium" />
      </label>
      <label className="block text-sm font-bold text-slate-700">Shop picture (optional)
        <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} className="mt-1 block w-full text-sm" />
      </label>
      <div>
        <div className="mb-1 text-sm font-bold text-slate-700">Opening hours (optional)</div>
        <div className="grid grid-cols-2 gap-2">
          <select value={open} onChange={(e) => setOpen(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm"><option value="">Opens</option>{times.map((t) => <option key={t}>{t}</option>)}</select>
          <select value={close} onChange={(e) => setClose(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm"><option value="">Closes</option>{times.map((t) => <option key={t}>{t}</option>)}</select>
        </div>
      </div>
      <button disabled={saving} className="w-full rounded-xl bg-green-600 py-3 text-sm font-black text-white disabled:opacity-60">{saving ? 'Saving...' : 'Add outlet'}</button>
    </form>
  );
}
