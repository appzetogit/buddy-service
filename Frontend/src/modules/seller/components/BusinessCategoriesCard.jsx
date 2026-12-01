import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Check, LayoutGrid } from "lucide-react";
import { toast } from "sonner";
import { sellerApi } from "../services/sellerApi";

/**
 * Business categories - the cards the admin made in Marketplace > Fast Fav & More.
 * The seller picks any number of them; customers open a card to see the shops that picked it.
 *
 *  - mode "profile": loads the saved selection, has its own Save button (Profile page).
 *  - mode "onboarding": controlled by the parent (`value` / `onChange`), no Save button (the parent saves on Next).
 */
export default function BusinessCategoriesCard({ mode = "profile", value, onChange, className = "" }) {
  const [available, setAvailable] = useState([]);
  const [saved, setSaved] = useState([]);
  const [draft, setDraft] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const controlled = mode === "onboarding";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await sellerApi.getBusinessCategories();
      const data = res?.data?.result || {};
      setAvailable(Array.isArray(data.available) ? data.available : []);
      const ids = Array.isArray(data.selectedIds) ? data.selectedIds : [];
      setSaved(ids);
      setDraft(ids);
      if (controlled && onChange && (!value || value.length === 0) && ids.length) onChange(ids);
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not load business categories");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selected = controlled ? value || [] : draft;
  const dirty = useMemo(
    () => selected.length !== saved.length || selected.some((id) => !saved.includes(id)),
    [selected, saved],
  );

  const toggle = (id) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    if (controlled) onChange?.(next);
    else setDraft(next);
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await sellerApi.updateBusinessCategories(draft);
      const ids = res?.data?.result?.selectedIds || draft;
      setSaved(ids);
      setDraft(ids);
      toast.success("Business categories saved");
    } catch (error) {
      toast.error(error?.response?.data?.message || "Could not save business categories");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`p-3.5 sm:p-5 rounded-xl border border-slate-200/80 bg-white shadow-xs space-y-3 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <h3 className="text-xs sm:text-sm font-semibold text-[#1c1c1e] tracking-tight flex items-center gap-1.5">
            <LayoutGrid className="h-4 w-4 text-green-600" /> Business categories
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Pick every category your shop belongs to. Customers see your shop when they open any of these.
          </p>
        </div>
        <span className="rounded-md bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border border-slate-100">
          {selected.length} selected
        </span>
      </div>

      {loading ? (
        <p className="py-6 text-center text-xs text-slate-400">Loading categories...</p>
      ) : available.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-400">No business categories are available yet.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {available.map((item) => {
            const on = selected.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggle(item.id)}
                className={`relative flex items-center gap-2.5 rounded-lg border p-2 text-left transition-colors ${
                  on ? "border-green-600 bg-green-50" : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                {item.imageUrl ? (
                  <img src={item.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover bg-slate-100" />
                ) : (
                  <span className="h-9 w-9 shrink-0 rounded-md bg-slate-100" />
                )}
                <span className="min-w-0 text-xs font-semibold text-slate-800 line-clamp-2">{item.label}</span>
                {on && (
                  <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-green-600 text-white">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {!controlled && !loading && available.length > 0 && (
        <div className="flex items-center justify-end gap-2 pt-1">
          {dirty && (
            <button
              type="button"
              onClick={() => setDraft(saved)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={!dirty || saving}
            className="rounded-lg bg-green-600 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save categories"}
          </button>
        </div>
      )}
    </div>
  );
}
