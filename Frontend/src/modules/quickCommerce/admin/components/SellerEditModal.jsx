import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { uploadAPI } from '@food/api';
import { adminApi } from '../services/adminApi';
import BusinessCategoriesEditor from './BusinessCategoriesEditor';
import PlannedOutletsAdmin from './PlannedOutletsAdmin';
import OnboardingLocationSection from '@food/components/restaurant/OnboardingLocationSection';

// Same four steps and fields as the seller's own onboarding form.
const STEPS = ['Business Profile', 'Store Details', 'Documents', 'Bank & UPI'];
const isPic = (f) => /^image\/(jpe?g|png|webp)$/i.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name);
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const GST_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;

const TOP = { shopName: 'shopName', email: 'email', phone: 'phone' };
const initial = (seller, section, key) => {
  if (!section) {
    if (key === 'name') return seller.ownerName || '';
    if (key === 'address') return seller.location || '';
    return seller[key] === undefined || seller[key] === null ? '' : String(seller[key]);
  }
  const v = seller[section]?.[key];
  if (key.endsWith('Expiry')) return v ? String(v).slice(0, 10) : '';
  return v ?? '';
};
const ALL = [
  [null, 'name'], [null, 'shopName'], [null, 'email'], [null, 'phone'], [null, 'address'], [null, 'lat'], [null, 'lng'],
  ...['businessType', 'alternatePhone', 'supportEmail', 'openingHours', 'shopImage', 'zoneId'].map((k) => ['shopInfo', k]),
  ...['panNumber', 'gstRegistered', 'gstNumber', 'gstLegalName', 'fssaiNumber', 'fssaiExpiry', 'fssaiImage', 'shopLicenseNumber',
    'shopLicenseExpiry', 'shopLicenseImage', 'medicalLicenseNumber', 'medicalLicenseExpiry', 'medicalLicenseImage'].map((k) => ['documents', k]),
  ...['bankName', 'accountHolderName', 'accountNumber', 'ifscCode', 'accountType', 'upiId', 'upiQrImage'].map((k) => ['bankInfo', k]),
];
// Typing filters: what cannot be valid is not accepted at all.
const personFmt = (x) => x.replace(/[^A-Za-z .'-]/g, '').replace(/^[^A-Za-z]+/, '').slice(0, 60);
const bankFmt = (x) => x.replace(/[^A-Za-z .&'-]/g, '').replace(/^[^A-Za-z]+/, '').slice(0, 60);
const shopFmt = (x) => x.replace(/[^A-Za-z0-9 &.,'()-]/g, '').replace(/^[^A-Za-z0-9]+/, '').slice(0, 80);
const emailFmt = (x) => x.replace(/\s/g, '').toLowerCase().slice(0, 100);
const phoneFmt = (x) => x.replace(/\D/g, '').slice(0, 10);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const MOBILE_RE = /^[6-9]\d{9}$/;
const UPI_RE = /^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.-]{1,}$/;
const idOf = (s, k) => `${s || ''}.${k}`;

// "10:00 AM - 8:30 PM" <-> two <input type="time"> values
const to24 = (t) => {
  const m = /(\d{1,2}):(\d{2})\s*([AP]M)/i.exec(t || '');
  if (!m) return '';
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === 'PM') h += 12;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
};
const to12 = (v) => {
  if (!v) return '';
  const [h, m] = v.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
const hoursParts = (s) => {
  const [a, b] = String(s || '').split(/\s*-\s*/);
  return [to24(a), to24(b)];
};

const inp = 'h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100';
const Field = ({ label, children, wide }) => (
  <div className={`flex flex-col gap-1.5 ${wide ? 'md:col-span-2' : ''}`}>
    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</label>
    {children}
  </div>
);

const SellerEditModal = ({ seller, onClose, onSaved }) => {
  const [form, setForm] = useState(() => Object.fromEntries(ALL.map(([s, k]) => [idOf(s, k), initial(seller, s, k)])));
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const creating = !(seller._id || seller.id); // blank seller = "Add seller"
  const [cards, setCards] = useState([]);
  const [catIds, setCatIds] = useState([]);
  const [outlets, setOutlets] = useState([]);
  useEffect(() => {
    if (!creating) return;
    adminApi.getHomeTiles().then((r) => {
      const rows = r?.data?.results || r?.data?.result || [];
      setCards((Array.isArray(rows) ? rows : []).filter((c) => c.status === 'active'));
    }).catch(() => {});
  }, [creating]);
  const [zones, setZones] = useState([]);
  useEffect(() => {
    adminApi.getZones({ limit: 1000 }).then((r) => {
      const d = r?.data?.data || r?.data?.result || r?.data || {};
      const list = Array.isArray(d) ? d : d.zones || d.items || [];
      setZones(list.map((z) => ({ ...z, source: 'quick', label: z.name || z.zoneName || 'Zone' })));
    }).catch(() => {});
  }, []);
  const v = (s, k) => form[idOf(s, k)] ?? '';
  const set = (s, k, val) => setForm((p) => ({ ...p, [idOf(s, k)]: val }));

  const pick = async (s, k, file, allowPdf) => {
    if (!file) return;
    if (!(isPic(file) || (allowPdf && isPdf(file)))) {
      toast.error(`${file.name}: only pictures${allowPdf ? ' or PDF' : ''} are allowed`);
      return;
    }
    try {
      const res = await uploadAPI.uploadMedia(file, { folder: 'seller/admin-edit' });
      const url = (res?.data?.data || res?.data)?.url;
      if (!url) throw new Error('No file link returned');
      set(s, k, url);
      toast.success('File uploaded');
    } catch (e) {
      toast.error(`Upload failed (${file.name}): ${e?.response?.data?.message || e.message}`);
    }
  };

  const save = async () => {
    // In edit mode only fields the admin changed are checked, so old records with odd data can still be saved.
    const same = (sec, k) => !creating && String(v(sec, k)) === String(initial(seller, sec, k));
    const bad = [
      [creating && !v(null, 'name').trim(), 'Enter the seller name'],
      [!same(null, 'name') && v(null, 'name') && v(null, 'name').trim().length < 2, 'Seller name is too short'],
      [creating && !v(null, 'shopName').trim(), 'Enter the shop name'],
      [!same(null, 'shopName') && v(null, 'shopName') && (v(null, 'shopName').trim().length < 2 || !/[A-Za-z]/.test(v(null, 'shopName'))), 'Shop name must have letters (at least 2 characters)'],
      [!same(null, 'email') && v(null, 'email') && !EMAIL_RE.test(v(null, 'email')), 'Enter a valid email (like name@example.com)'],
      [creating && !v(null, 'phone'), 'Enter the primary phone number'],
      [!same(null, 'phone') && v(null, 'phone') && !MOBILE_RE.test(v(null, 'phone')), 'Primary phone must be a 10 digit mobile number starting with 6-9'],
      [!same('shopInfo', 'alternatePhone') && v('shopInfo', 'alternatePhone') && !MOBILE_RE.test(v('shopInfo', 'alternatePhone')), 'Alternate phone must be a 10 digit mobile number starting with 6-9'],
      [!same('shopInfo', 'alternatePhone') && v('shopInfo', 'alternatePhone') && v('shopInfo', 'alternatePhone') === v(null, 'phone'), 'Alternate phone cannot be the same as the primary phone'],
      [!same('shopInfo', 'supportEmail') && v('shopInfo', 'supportEmail') && !EMAIL_RE.test(v('shopInfo', 'supportEmail')), 'Enter a valid support email'],
      [creating && !v('shopInfo', 'zoneId'), 'Select the service zone (Store Details step)'],
      [creating && !(Number(v(null, 'lat')) && Number(v(null, 'lng'))), 'Pin the store location on the map (Store Details step)'],
      [!same('bankInfo', 'accountHolderName') && v('bankInfo', 'accountHolderName') && v('bankInfo', 'accountHolderName').trim().length < 2, 'Enter the account holder name properly'],
      [!same('bankInfo', 'upiId') && v('bankInfo', 'upiId') && !UPI_RE.test(v('bankInfo', 'upiId')), 'UPI ID is not valid (like name@okhdfcbank)'],
      [!same('documents', 'fssaiExpiry') && v('documents', 'fssaiExpiry') && v('documents', 'fssaiNumber') === '', 'Enter the FSSAI number with its expiry date'],
      [!same('documents', 'shopLicenseExpiry') && v('documents', 'shopLicenseExpiry') && !v('documents', 'shopLicenseNumber').trim(), 'Enter the Shop license number with its expiry date'],
      [!same('documents', 'medicalLicenseExpiry') && v('documents', 'medicalLicenseExpiry') && !v('documents', 'medicalLicenseNumber').trim(), 'Enter the Medical license number with its expiry date'],
      [!same('documents', 'gstRegistered') && v('documents', 'gstRegistered') && v('documents', 'gstNumber') && !GST_RE.test(v('documents', 'gstNumber')), 'GST number is not valid'],
      [!same('documents', 'panNumber') && v('documents', 'panNumber') && !PAN_RE.test(v('documents', 'panNumber')), 'PAN number is not valid'],
      [!same('bankInfo', 'ifscCode') && v('bankInfo', 'ifscCode') && !IFSC_RE.test(v('bankInfo', 'ifscCode')), 'IFSC code is not valid'],
      [!same('bankInfo', 'accountNumber') && v('bankInfo', 'accountNumber') && !/^\d{9,18}$/.test(v('bankInfo', 'accountNumber')), 'Account number must be 9-18 digits'],
      [!same('documents', 'fssaiNumber') && v('documents', 'fssaiNumber') && !/^\d{14}$/.test(v('documents', 'fssaiNumber')), 'FSSAI number must be 14 digits'],
    ].find(([cond]) => cond);
    if (bad) return toast.error(bad[1]);

    const body = { bankInfo: {}, documents: {}, shopInfo: {} };
    ALL.forEach(([s, k]) => {
      const val = v(s, k);
      if (String(val) === String(initial(seller, s, k))) return; // send only what changed
      if (s) body[s][k] = val; else body[k] = val;
      if (k === 'zoneId') {
        const z = zones.find((x) => String(x._id || x.id) === String(val));
        body.shopInfo.zoneName = z?.name || z?.zoneName || '';
        body.shopInfo.zoneSource = val ? 'quick' : '';
      }
    });
    if (body.lat !== undefined || body.lng !== undefined) { // location is saved as a pair
      body.lat = String(v(null, 'lat'));
      body.lng = String(v(null, 'lng'));
    }
    if (!creating && !Object.keys(body.bankInfo).length && !Object.keys(body.documents).length && !Object.keys(body.shopInfo).length
      && Object.keys(body).length === 3) {
      return toast.info('Nothing changed');
    }
    setBusy(true);
    try {
      if (creating) {
        const r = await adminApi.createSeller({ ...body, businessCategoryIds: catIds, outlets: outlets.filter((o) => o.shopName.trim()) });
        toast.success(r?.data?.message || 'Seller added');
      } else {
        await adminApi.updateSellerProfile(seller._id || seller.id, body);
        toast.success('Seller updated');
      }
      onSaved();
    } catch (e) {
      toast.error(e?.response?.data?.message || (creating ? 'Could not add seller' : 'Could not update seller'));
    } finally {
      setBusy(false);
    }
  };

  const text = (s, k, label, opts = {}) => (
    <Field label={label} wide={opts.wide} key={idOf(s, k)}>
      <input className={inp} type={opts.type || 'text'} placeholder={opts.ph || label} value={v(s, k)}
        onChange={(e) => set(s, k, opts.fmt ? opts.fmt(e.target.value) : e.target.value)} />
    </Field>
  );
  const file = (s, k, label, allowPdf) => {
    const url = v(s, k);
    return (
      <Field label={label} key={idOf(s, k)}>
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 p-2">
          {url && (/\.pdf($|\?)/i.test(url)
            ? <a href={url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-600 underline">PDF</a>
            : <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="" className="h-12 w-12 rounded-lg border object-cover" /></a>)}
          <input type="file" className="text-xs" accept={allowPdf ? 'image/*,application/pdf' : 'image/*'}
            onChange={(e) => { pick(s, k, e.target.files?.[0], allowPdf); e.target.value = ''; }} />
        </div>
      </Field>
    );
  };
  const [openT, closeT] = hoursParts(v('shopInfo', 'openingHours'));
  const setHours = (a, b) => set('shopInfo', 'openingHours', a && b ? `${to12(a)} - ${to12(b)}` : '');
  const up = (x) => x.toUpperCase();

  const body = [
    <div key="s1" className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Business type" wide>
          <select className={inp} value={v('shopInfo', 'businessType')} onChange={(e) => set('shopInfo', 'businessType', e.target.value)}>
            <option value="">Select business type</option>
            <option value="Quick Commerce">Marketplace</option>
            {v('shopInfo', 'businessType') && v('shopInfo', 'businessType') !== 'Quick Commerce' && (
              <option value={v('shopInfo', 'businessType')}>{v('shopInfo', 'businessType')}</option>
            )}
          </select>
        </Field>
      </div>
      {creating ? (<>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-sm font-bold text-slate-900">Business categories</p>
          <p className="mb-3 text-xs text-slate-500">The cards made in Fast Fav &amp; More. Customers filter shops by these.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {cards.map((c) => {
              const cid = String(c._id);
              const on = catIds.includes(cid);
              return (
                <button key={cid} type="button" onClick={() => setCatIds((p) => (on ? p.filter((x) => x !== cid) : [...p, cid]))} className={`flex items-center gap-2 rounded-lg border p-2 text-left text-sm font-medium ${on ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                  {c.imageUrl ? <img src={c.imageUrl} alt="" className="h-8 w-8 rounded-md object-cover" /> : <span className="h-8 w-8 rounded-md bg-slate-100" />}
                  <span className="min-w-0 flex-1">{c.label}</span>
                  {on && <span className="text-emerald-600">✓</span>}
                </button>
              );
            })}
          </div>
        </div>
        <PlannedOutletsAdmin cards={cards} value={outlets} onChange={setOutlets} defaultCats={catIds} />
      </>) : (
        <BusinessCategoriesEditor sellerId={seller._id || seller.id} selectedIds={seller.businessCategoryIds || []} onSaved={() => {}} />
      )}
    </div>,
    <div key="s2" className="grid gap-4 md:grid-cols-2">
      {text(null, 'name', 'Seller name *', { ph: 'Owner full name (letters only)', fmt: personFmt })}
      {text(null, 'shopName', 'Shop name *', { ph: 'e.g. Fresh Mart', fmt: shopFmt })}
      {text(null, 'email', 'Email', { ph: 'name@example.com', type: 'email', fmt: emailFmt })}
      {text(null, 'phone', 'Primary phone (OTP login number) *', { ph: '10-digit mobile number', fmt: phoneFmt })}
      {text('shopInfo', 'alternatePhone', 'Alternate phone', { ph: '10-digit mobile number', fmt: phoneFmt })}
      {text('shopInfo', 'supportEmail', 'Support email', { ph: 'support@example.com', type: 'email', fmt: emailFmt })}
      <div className="space-y-3 md:col-span-2">
        <div>
          <p className="text-sm font-bold text-slate-900">Store location</p>
          <p className="mt-0.5 text-xs font-medium text-slate-500">Pick the service zone, then search or pin the store on the map.</p>
        </div>
        <OnboardingLocationSection
          zoneId={String(v('shopInfo', 'zoneId') || '')}
          zones={zones}
          zonesLoading={false}
          isEditing
          location={{ formattedAddress: v(null, 'address'), latitude: v(null, 'lat'), longitude: v(null, 'lng') }}
          onZoneChange={(id) => set('shopInfo', 'zoneId', id)}
          onLocationChange={(loc) => setForm((p) => ({
            ...p,
            '.address': loc.formattedAddress || p['.address'],
            '.lat': loc.latitude ?? p['.lat'],
            '.lng': loc.longitude ?? p['.lng'],
          }))}
          zoneError=""
          locationError=""
        />
      </div>
      <Field label="Opening hours">
        <div className="flex items-center gap-2">
          <input className={inp} type="time" value={openT} onChange={(e) => setHours(e.target.value, closeT)} />
          <span className="text-xs text-slate-400">to</span>
          <input className={inp} type="time" value={closeT} onChange={(e) => setHours(openT, e.target.value)} />
        </div>
      </Field>
      {file('shopInfo', 'shopImage', 'Shop photo')}
    </div>,
    <div key="s3" className="grid gap-4 md:grid-cols-2">
      {text('documents', 'panNumber', 'PAN number', { ph: 'e.g. ABCDE1234F', fmt: (x) => up(x).replace(/[^A-Z0-9]/g, '').slice(0, 10) })}
      <label className="flex h-11 items-center gap-3 self-end rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700">
        <input type="checkbox" checked={!!v('documents', 'gstRegistered')} onChange={(e) => set('documents', 'gstRegistered', e.target.checked)} />
        GST registered
      </label>
      {v('documents', 'gstRegistered') && <>
        {text('documents', 'gstNumber', 'GST number', { ph: 'e.g. 22ABCDE1234F1Z5', fmt: (x) => up(x).replace(/[^A-Z0-9]/g, '').slice(0, 15) })}
        {text('documents', 'gstLegalName', 'GST legal name', { fmt: shopFmt })}
      </>}
      {text('documents', 'fssaiNumber', 'FSSAI number', { ph: '14 digits', fmt: (x) => x.replace(/\D/g, '').slice(0, 14) })}
      {text('documents', 'fssaiExpiry', 'FSSAI expiry date', { type: 'date' })}
      {file('documents', 'fssaiImage', 'FSSAI image', true)}
      {text('documents', 'shopLicenseNumber', 'Shop license number')}
      {text('documents', 'shopLicenseExpiry', 'Shop license expiry date', { type: 'date' })}
      {file('documents', 'shopLicenseImage', 'Shop license image', true)}
      {text('documents', 'medicalLicenseNumber', 'Medical license number')}
      {text('documents', 'medicalLicenseExpiry', 'Medical license expiry date', { type: 'date' })}
      {file('documents', 'medicalLicenseImage', 'Medical license image', true)}
    </div>,
    <div key="s4" className="grid gap-4 md:grid-cols-2">
      {text('bankInfo', 'bankName', 'Bank name', { fmt: bankFmt })}
      {text('bankInfo', 'accountHolderName', 'Account holder name', { ph: 'As on the bank account (letters only)', fmt: personFmt })}
      {text('bankInfo', 'accountNumber', 'Account number', { ph: '9-18 digits', fmt: (x) => x.replace(/\D/g, '').slice(0, 18) })}
      {text('bankInfo', 'ifscCode', 'IFSC code', { ph: 'e.g. ABCD0EF1234', fmt: (x) => up(x).replace(/[^A-Z0-9]/g, '').slice(0, 11) })}
      <Field label="Account type">
        <select className={inp} value={v('bankInfo', 'accountType')} onChange={(e) => set('bankInfo', 'accountType', e.target.value)}>
          <option value="">Select account type</option>
          {['Savings', 'Current', 'Salary', 'Fixed Deposit', 'Recurring Deposit'].map((t) => <option key={t} value={t}>{t} Account</option>)}
        </select>
      </Field>
      {text('bankInfo', 'upiId', 'UPI ID (optional)', { ph: 'e.g. name@okhdfcbank' })}
      {file('bankInfo', 'upiQrImage', 'UPI QR image (optional)')}
    </div>,
  ];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-3">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-2xl">
        <div className="border-b border-slate-100 px-6 py-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900">{creating ? 'Add seller' : `Edit seller · ${seller.shopName}`}</h3>
              <p className="text-xs text-slate-500">{creating ? 'Added by admin: approved at once. Missing documents keep the shop hidden from customers until Full Approve.' : 'Saved directly, no re-approval needed.'}</p>
            </div>
            <button type="button" onClick={onClose} className="text-xl leading-none text-slate-400 hover:text-slate-700" aria-label="Close">×</button>
          </div>
          <div className="mt-4 flex gap-2">
            {STEPS.map((t, i) => (
              <button key={t} type="button" onClick={() => setStep(i)}
                className={`flex-1 rounded-lg px-2 py-2 text-[11px] font-bold transition ${i === step ? 'bg-green-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>
                {i + 1}. {t}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-y-auto px-6 py-5">{body[step]}</div>
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-6 py-4">
          <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 disabled:opacity-40">Back</button>
          <div className="flex gap-3">
            {step < STEPS.length - 1 && (
              <button type="button" onClick={() => setStep(step + 1)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700">Next</button>
            )}
            <button type="button" disabled={busy} onClick={save} className="rounded-xl bg-green-600 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">
              {busy ? 'Saving…' : creating ? 'Add seller' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SellerEditModal;
