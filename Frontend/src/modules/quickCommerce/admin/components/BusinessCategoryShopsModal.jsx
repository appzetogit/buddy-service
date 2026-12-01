import React, { useEffect, useState } from 'react';
import { X, Store } from 'lucide-react';
import { adminApi } from '../services/adminApi';

/** Every shop (any approval state) that picked one Fast Fav & More card as a business category. */
export default function BusinessCategoryShopsModal({ card, onClose }) {
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!card?._id) return undefined;
    let alive = true;
    setLoading(true);
    adminApi
      .getHomeTileSellers(card._id)
      .then((res) => {
        if (alive) setShops(Array.isArray(res?.data?.results) ? res.data.results : []);
      })
      .catch(() => {
        if (alive) setShops([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [card?._id]);

  if (!card) return null;

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">{card.label}</h3>
            <p className="text-xs text-slate-500">{loading ? 'Loading shops...' : `${shops.length} shop${shops.length === 1 ? '' : 's'} picked this category`}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">
          {!loading && shops.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">No shop has picked this category yet.</div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {shops.map((shop) => (
                <li key={shop.id} className="flex items-center gap-3 py-3">
                  {shop.shopImage ? (
                    <img src={shop.shopImage} alt="" className="h-10 w-10 shrink-0 rounded-lg bg-slate-100 object-cover" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                      <Store className="h-5 w-5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900">{shop.shopName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {[shop.ownerName, shop.phone, shop.zoneName].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${
                      shop.approvalStatus === 'approved' && shop.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {shop.approvalStatus === 'approved' && !shop.isActive ? 'inactive' : shop.approvalStatus}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
