import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Trash2, AlertTriangle, Loader2 } from "lucide-react";

/**
 * Confirm popup for deleting an order / trip / delivery from the admin list (Food, QC, Taxi).
 * `note` = extra line about what else goes away.
 * `live` = the order is still running: the server cancels it first, then hides it.
 */
export default function ConfirmDeleteDialog({
  open,
  noun = "order",
  subject = "",
  live = false,
  note = "",
  busy = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onCancel?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      onClick={() => !busy && onCancel?.()}
      role="presentation"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 overflow-hidden"
      >
        <div className="px-6 pt-6 pb-4 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 ring-8 ring-red-50/60">
            <Trash2 className="h-6 w-6 text-red-600" />
          </div>
          <h3 id="confirm-delete-title" className="text-lg font-bold text-slate-900">
            Delete this {noun}?
          </h3>
          {subject ? (
            <p className="mt-2 inline-block rounded-lg bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-700">
              {subject}
            </p>
          ) : null}
          <p className="mt-3 text-sm text-slate-500">
            It will be removed from the admin list. Payments, earnings and reports keep the record.
          </p>
          {note ? <p className="mt-2 text-sm font-medium text-slate-700">{note}</p> : null}
          {live ? (
            <div className="mt-4 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-left">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <p className="text-xs leading-relaxed text-amber-800">
                This {noun} is still running. Deleting will <b>cancel it first</b> (the rider/driver is freed and the customer is
                notified and refunded as per the cancel rules), then remove it from the list.
              </p>
            </div>
          ) : null}
        </div>
        <div className="flex gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Keep it
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            {busy ? "Deleting..." : "Yes, delete"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
