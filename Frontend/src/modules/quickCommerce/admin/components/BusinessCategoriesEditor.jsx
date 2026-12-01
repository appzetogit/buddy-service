import React, { useEffect, useMemo, useState } from 'react';
import { Check, LayoutGrid } from 'lucide-react';
import { toast } from 'sonner';
import { adminApi } from '../services/adminApi';

/**
 * Admin view of one seller's business categories (the Fast Fav & More cards the seller picked).
 * Shows the selection and lets the admin fix it - same rules as the seller's own Profile screen.
 */
export default function BusinessCategoriesEditor({ sellerId, selectedIds = [], onSaved }) {
  const [cards, setCards] = useState([]);
  const [saved, setSaved] = useState(selectedIds.map(String));
  const [draft, setDraft] = useState(selectedIds.map(String));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await adminApi.getHomeTiles();
        const list = res?.data?.results || res?.data?.result || [];
        if (alive) setCards(Array.isArray(list) ? list : []);
      } catch {
        if (alive) setCards([]);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const ids = selectedIds.map(String);
    setSaved(ids);
    setDraft(ids);
  }, [selectedIds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // active cards, plus any inactive card the seller already has (so it is visible and can be removed)
  const visible = useMemo(
    () => cards.filter((card) => card.status === 'active' || saved.includes(String(card._id))),
    [cards, saved],
  );
  const dirty = draft.length !== saved.length || draft.some((id) => !saved.includes(id));

  const toggle = (id) => setDraft((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const save = async () => {
    setSaving(true);
    try {
      const res = await adminApi.setSellerBusinessCategories(sellerId, draft);
      const ids = res?.data?.result?.selectedIds || draft;
      setSaved(ids);
      setDraft(ids);
      toast.success('Business categories saved');
      onSaved?.(res?.data?.result?.selected || []);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not save business categories');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-slate-900">
            <LayoutGrid className="h-4 w-4 text-emerald-600" /> Business categories
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Fast Fav &amp; More cards this shop belongs to. Customers see the shop when they open any of them.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">{draft.length} selected</span>
      </div>
      <div className="space-y-4 p-5">
        {loading ? (
          <p className="text-sm text-slate-400">Loading categories...</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-slate-400">No cards yet. Add them in Marketing Tools &gt; Fast Fav &amp; More.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {visible.map((card) => {
              const id = String(card._id);
              const on = draft.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => toggle(id)}
                  className={`relative flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                    on ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  {card.imageUrl ? (
                    <img src={card.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-md bg-slate-100 object-cover" />
                  ) : (
                    <span className="h-9 w-9 shrink-0 rounded-md bg-slate-100" />
                  )}
                  <span className="min-w-0 text-sm font-medium text-slate-800">
                    {card.label}
                    {card.status !== 'active' && <span className="ml-1 text-[10px] text-slate-400">(inactive)</span>}
                  </span>
                  {on && (
                    <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        <div className="flex justify-end gap-3">
          {dirty && (
            <button
              type="button"
              onClick={() => setDraft(saved)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={!dirty || saving}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save categories'}
          </button>
        </div>
      </div>
    </div>
  );
}
