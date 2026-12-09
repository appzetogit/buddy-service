import { createPortal } from "react-dom";

/** Shown at checkout when every driver nearby is busy: the customer can queue the order or go back. */
export default function DriversBusyModal({ open, minutes, onWait, onClose }) {
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <h2 className="text-lg font-bold text-gray-900">All drivers are busy right now</h2>
        <p className="mt-2 text-sm text-gray-600">
          Place the order anyway and we will keep it in the queue. The first driver who is free will take it
          {minutes ? ` (we wait up to ${minutes} minutes; if nobody is free the order is cancelled and refunded)` : ""}.
        </p>
        <div className="mt-5 flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-gray-300 py-2.5 text-sm font-semibold text-gray-700">
            Not now
          </button>
          <button type="button" onClick={onWait} className="flex-1 rounded-xl bg-green-600 py-2.5 text-sm font-semibold text-white">
            Place order &amp; wait
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
