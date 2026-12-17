import { useEffect, useRef } from "react";

/** The three states an approved restaurant / seller / driver can be in (see verification.js). */
const STATES = [
  { key: "complete", label: "Full approved · documents complete", short: "Docs complete", cls: "bg-green-100 text-green-800 border-green-200" },
  { key: "pending", label: "Full approved · documents pending", short: "Docs pending", cls: "bg-amber-100 text-amber-800 border-amber-200" },
  { key: "hold", label: "On hold (limited)", short: "On hold", cls: "bg-red-100 text-red-700 border-red-200" },
];

/** Filter buttons above an admin list. `counts` = { complete, pending, hold }. */
export function DocStatusFilter({ value, onChange, counts = {}, className = "" }) {
  const total = STATES.reduce((sum, s) => sum + (counts[s.key] || 0), 0);
  const options = [{ key: "", label: "All", cls: "bg-slate-900 text-white border-slate-900", count: total }, ...STATES.map((s) => ({ ...s, count: counts[s.key] || 0 }))];
  return (
    <div role="group" aria-label="Filter by document status" className={`flex flex-wrap gap-2 ${className}`}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${value === o.key ? `${o.cls} ring-2 ring-slate-400/50` : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
        >
          {o.label} ({o.count})
        </button>
      ))}
    </div>
  );
}

/** Tag under a name in a list, naming the missing documents. */
export function DocStatusTag({ status, missing }) {
  const state = STATES.find((s) => s.key === status);
  if (!state) return null;
  return (
    <span className="mt-1 block whitespace-normal text-left">
      <span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${state.cls}`}>{state.short}</span>
      {missing?.length > 0 && <span className="ml-1 text-[10px] font-medium text-slate-500">Missing: {missing.join(", ")}</span>}
    </span>
  );
}

/** Reload a list when a document is saved, or Full Approve / Hold is pressed. */
export function useVerificationChanged(reload) {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    const handler = () => latest.current();
    window.addEventListener("verification-changed", handler);
    return () => window.removeEventListener("verification-changed", handler);
  }, []);
}
