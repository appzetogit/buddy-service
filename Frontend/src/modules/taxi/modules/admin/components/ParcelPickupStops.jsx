import React from 'react';
import { BACKEND_ORIGIN } from '@taxi/shared/api/session';

const mediaUrl = (u) => (String(u).startsWith('http') ? u : `${BACKEND_ORIGIN}${u}`);
const time = (value) =>
  value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

export const isMultiPickup = (parcel) => (parcel?.pickupStops?.length || 0) > 1;

const escapeHtml = (value) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Customer-typed text goes into the print window as HTML, so escape every string first. */
export const escapeStrings = (row) =>
  JSON.parse(JSON.stringify(row, (_key, value) => (typeof value === 'string' ? escapeHtml(value) : value)));

/** Invoice table rows, one per pickup (pass an already escaped parcel). */
export const pickupStopRows = (parcel) =>
  parcel.pickupStops
    .map((s, i) => `<tr><th>Pickup #${i + 1}</th><td>${s.address || '--'}${s.contactName || s.contactMobile ? `<br/>${s.contactName || ''} ${s.contactMobile || ''}` : ''}</td></tr>`)
    .join('');

const BADGE = {
  picked_up: 'bg-emerald-100 text-emerald-700',
  arrived: 'bg-amber-100 text-amber-700',
  pending: 'bg-slate-100 text-slate-600',
};

/** Every pickup of a multi-pickup parcel: place, contact, progress, OTP and photo. */
export default function ParcelPickupStops({ parcel }) {
  if (!isMultiPickup(parcel)) return null;
  const stops = parcel.pickupStops;
  return (
    <div className="bg-indigo-50/60 rounded-xl p-4 border border-indigo-100 space-y-2.5">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider">
          Multi-Pickup Stops ({stops.length} Pickups → 1 Drop)
        </p>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
          {stops.filter((s) => s.status === 'picked_up').length}/{stops.length} Picked Up
        </span>
      </div>
      {stops.map((stop, idx) => {
        const [lng, lat] = stop.location?.coordinates || [];
        return (
          <div key={idx} className="bg-white rounded-lg p-2.5 border border-indigo-100 flex items-start justify-between gap-3 text-xs">
            <div className="space-y-0.5 flex-1 min-w-0">
              <p className="font-bold text-slate-900">
                Pickup #{idx + 1}
                <span className={`ml-2 text-[10px] px-1.5 py-0.5 rounded uppercase ${BADGE[stop.status] || BADGE.pending}`}>
                  {String(stop.status || 'pending').replace('_', ' ')}
                </span>
              </p>
              <p className="text-slate-600">{stop.address || 'Address unavailable'}</p>
              {lat && lng ? (
                <a href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noreferrer" className="text-[10px] font-semibold text-blue-600">
                  Open in map
                </a>
              ) : null}
              {(stop.contactName || stop.contactMobile) && (
                <p className="text-slate-700">Contact: {[stop.contactName, stop.contactMobile].filter(Boolean).join(' • ')}</p>
              )}
              {stop.instructions && <p className="text-slate-700">Instructions: {stop.instructions}</p>}
              {stop.otp && <p className="text-slate-700">Pickup OTP: <span className="font-mono font-bold">{stop.otp}</span></p>}
              {stop.arrivedAt && <p className="text-[10px] text-slate-500">Driver arrived: {time(stop.arrivedAt)}</p>}
              {stop.otpVerifiedAt && <p className="text-[10px] text-emerald-700 font-semibold">OTP verified: {time(stop.otpVerifiedAt)}</p>}
              {stop.pickedUpAt && <p className="text-[10px] text-emerald-700 font-semibold">Picked up: {time(stop.pickedUpAt)}</p>}
            </div>
            {stop.pickupProof?.url ? (
              <a href={mediaUrl(stop.pickupProof.url)} target="_blank" rel="noreferrer" className="shrink-0">
                <img src={mediaUrl(stop.pickupProof.url)} alt={`Pickup ${idx + 1}`} className="h-16 w-16 rounded-md border border-slate-200 object-cover" />
              </a>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
