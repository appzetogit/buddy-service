import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { uploadAPI } from '@food/api';
import { adminApi } from '../services/adminApi';

// [section, key, label, kind]  kind: text | date | bool | image (picture) | doc (picture or PDF)
const FIELDS = [
  ['Store & owner', [
    [null, 'shopName', 'Shop name'], [null, 'name', 'Owner name'], [null, 'email', 'Email'], [null, 'phone', 'Phone (login number)'],
    [null, 'address', 'Store address'], [null, 'lat', 'Latitude'], [null, 'lng', 'Longitude'], ['shopInfo', 'zoneId', 'Service zone', 'zone'], ['shopInfo', 'alternatePhone', 'Alternate phone'], ['shopInfo', 'supportEmail', 'Support email'],
    ['shopInfo', 'openingHours', 'Opening hours (9:00 AM - 10:00 PM)'], ['shopInfo', 'shopImage', 'Shop image', 'image'],
  ]],
  ['Bank & UPI', [
    ['bankInfo', 'bankName', 'Bank name'], ['bankInfo', 'accountHolderName', 'Account holder'], ['bankInfo', 'accountNumber', 'Account number'],
    ['bankInfo', 'ifscCode', 'IFSC'], ['bankInfo', 'accountType', 'Account type'], ['bankInfo', 'upiId', 'UPI ID'], ['bankInfo', 'upiQrImage', 'UPI QR', 'image'],
  ]],
  ['Documents', [
    ['documents', 'panNumber', 'PAN number'], ['documents', 'gstRegistered', 'GST registered', 'bool'], ['documents', 'gstNumber', 'GST number'],
    ['documents', 'gstLegalName', 'GST legal name'], ['documents', 'fssaiNumber', 'FSSAI number'], ['documents', 'fssaiExpiry', 'FSSAI expiry', 'date'],
    ['documents', 'fssaiImage', 'FSSAI file', 'doc'], ['documents', 'shopLicenseNumber', 'Shop licence number'], ['documents', 'shopLicenseExpiry', 'Shop licence expiry', 'date'],
    ['documents', 'shopLicenseImage', 'Shop licence file', 'doc'], ['documents', 'medicalLicenseNumber', 'Medical licence number'],
    ['documents', 'medicalLicenseExpiry', 'Medical licence expiry', 'date'], ['documents', 'medicalLicenseImage', 'Medical licence file', 'doc'],
  ]],
];

const isPic = (f) => /^image\/(jpe?g|png|webp)$/i.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name);
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const initial = (seller, section, key) => {
  if (key === 'shopName' || key === 'email') return seller[key] || '';
  if (key === 'name') return seller.ownerName || '';
  if (key === 'phone') return seller.phone || '';
  if (key === 'address') return seller.location || '';
  if (key === 'lat' || key === 'lng') return seller[key] === undefined || seller[key] === null ? '' : String(seller[key]);
  const v = seller[section]?.[key];
  if (key.endsWith('Expiry')) return v ? String(v).slice(0, 10) : '';
  return v ?? '';
};

const SellerEditModal = ({ seller, onClose, onSaved }) => {
  const [form, setForm] = useState(() => {
    const f = {};
    FIELDS.forEach(([, rows]) => rows.forEach(([s, k]) => { f[`${s || ''}.${k}`] = initial(seller, s, k); }));
    return f;
  });
  const [busy, setBusy] = useState(false);
  const [zones, setZones] = useState([]);
  useEffect(() => {
    adminApi.getZones({ limit: 1000 }).then((r) => {
      const d = r?.data?.data || r?.data?.result || r?.data || {};
      setZones(Array.isArray(d) ? d : d.zones || d.items || []);
    }).catch(() => {});
  }, []);
  const set = (id, v) => setForm((p) => ({ ...p, [id]: v }));

  const pick = async (id, file, allowPdf) => {
    if (!file) return;
    if (!(isPic(file) || (allowPdf && isPdf(file)))) {
      toast.error(`${file.name}: only pictures${allowPdf ? ' or PDF' : ''} are allowed`);
      return;
    }
    try {
      const res = await uploadAPI.uploadMedia(file, { folder: 'seller/admin-edit' });
      const url = (res?.data?.data || res?.data)?.url;
      if (!url) throw new Error('No file link returned');
      set(id, url);
      toast.success('File uploaded');
    } catch (e) {
      toast.error(`Upload failed (${file.name}): ${e?.response?.data?.message || e.message}`);
    }
  };

  const save = async () => {
    const body = { bankInfo: {}, documents: {}, shopInfo: {} };
    FIELDS.forEach(([, rows]) => rows.forEach(([s, k]) => {
      const v = form[`${s || ''}.${k}`];
      if (v === initial(seller, s, k)) return; // send only what changed
      if (s) body[s][k] = v; else body[k] = v;
      if (k === 'zoneId') {
        const z = zones.find((x) => String(x._id || x.id) === String(v));
        body.shopInfo.zoneName = z?.name || z?.zoneName || '';
        body.shopInfo.zoneSource = v ? 'quick' : '';
      }
    }));
    // The location is only saved as a pair, so send both numbers whenever one of them changed.
    if (body.lat !== undefined || body.lng !== undefined) {
      body.lat = form['.lat'];
      body.lng = form['.lng'];
    }
    if (Object.values(body).every((v) => (typeof v === 'object' ? !Object.keys(v).length : false))) {
      toast.info('Nothing changed');
      return;
    }
    setBusy(true);
    try {
      await adminApi.updateSellerProfile(seller._id || seller.id, body);
      toast.success('Seller updated');
      onSaved();
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not update seller');
    } finally {
      setBusy(false);
    }
  };

  const input = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm';
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-3">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-2xl">
        <div className="border-b border-slate-100 px-6 py-4">
          <h3 className="text-lg font-bold text-slate-900">Edit seller profile</h3>
          <p className="text-xs text-slate-500">Changes made here are saved directly (no re-approval needed).</p>
        </div>
        <div className="space-y-6 overflow-y-auto px-6 py-5">
          {FIELDS.map(([title, rows]) => (
            <div key={title}>
              <h4 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">{title}</h4>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {rows.map(([s, k, label, kind]) => {
                  const id = `${s || ''}.${k}`;
                  return (
                    <label key={id} className="block text-xs font-semibold text-slate-600">
                      {label}
                      {kind === 'zone' ? (
                        <select className={input} value={String(form[id] || '')} onChange={(e) => set(id, e.target.value)}>
                          <option value="">{seller.zoneName ? `Keep current (${seller.zoneName})` : 'Not set'}</option>
                          {zones.map((z) => (
                            <option key={z._id || z.id} value={z._id || z.id}>{z.name || z.zoneName}</option>
                          ))}
                        </select>
                      ) : kind === 'bool' ? (
                        <select className={input} value={String(!!form[id])} onChange={(e) => set(id, e.target.value === 'true')}>
                          <option value="false">No</option><option value="true">Yes</option>
                        </select>
                      ) : kind === 'image' || kind === 'doc' ? (
                        <div className="mt-1 flex items-center gap-3">
                          {form[id] && /\.pdf($|\?)/i.test(form[id])
                            ? <a href={form[id]} target="_blank" rel="noreferrer" className="text-blue-600 underline">PDF</a>
                            : form[id] && <img src={form[id]} alt="" className="h-12 w-12 rounded border object-cover" />}
                          <input type="file" accept={kind === 'doc' ? 'image/*,application/pdf' : 'image/*'}
                            onChange={(e) => { pick(id, e.target.files?.[0], kind === 'doc'); e.target.value = ''; }} />
                        </div>
                      ) : (
                        <input className={input} type={kind === 'date' ? 'date' : 'text'} value={form[id] ?? ''} onChange={(e) => set(id, e.target.value)} />
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-3 border-t border-slate-100 px-6 py-4">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600">Cancel</button>
          <button type="button" disabled={busy} onClick={save} className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SellerEditModal;
