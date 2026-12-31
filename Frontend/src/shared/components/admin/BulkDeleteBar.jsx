import { useEffect, useState } from "react";

/** Ticked row ids for a list; `resetKey` changes (new filter or search) clear them. */
export function useRowSelection(resetKey) {
  const [selected, setSelected] = useState(() => new Set());
  useEffect(() => setSelected(new Set()), [resetKey]);
  const setMany = (ids, on) =>
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(String(id)) : next.delete(String(id))));
      return next;
    });
  return { selected, setMany, clear: () => setSelected(new Set()) };
}

export default function BulkDeleteBar({ selectedCount, totalCount, onSelectAll, onClear, onDelete, busy, noun, children }) {
  if (!totalCount) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 px-6 py-3 border-b border-slate-200 bg-slate-50 text-sm">
      <span className="font-semibold text-slate-700">{selectedCount} selected</span>
      {selectedCount < totalCount && (
        <button type="button" disabled={busy} onClick={onSelectAll} className="font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50">
          Select all {totalCount} {noun}
        </button>
      )}
      {selectedCount > 0 && (
        <>
          <button type="button" disabled={busy} onClick={onClear} className="font-semibold text-slate-500 hover:text-slate-700 disabled:opacity-50">
            Clear
          </button>
          {children}
          <button type="button" disabled={busy} onClick={onDelete} className="ml-auto rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-50">
            {busy ? "Please wait..." : `Delete selected (${selectedCount})`}
          </button>
        </>
      )}
    </div>
  );
}
