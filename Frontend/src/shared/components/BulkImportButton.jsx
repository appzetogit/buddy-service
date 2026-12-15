import { useEffect, useRef, useState } from "react";

/**
 * Progress of one bulk import. value: null (idle), 0-99 (running), "done".
 * Sending the file is the first 15%; the rest is the rows the server has imported so far (see runBulkJob).
 * 100% is only shown as "done", once the import has really finished.
 */
const UPLOAD_SHARE = 15;
export function useUploadProgress() {
  const [value, setValue] = useState(null);
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    value,
    begin: () => {
      clearTimeout(timer.current);
      setValue(0);
    },
    onUploadProgress: (e) => setValue(e.total ? Math.round((e.loaded * UPLOAD_SHARE) / e.total) : 0),
    onJobProgress: (processed, total) =>
      setValue((prev) => Math.min(99, Math.max(typeof prev === "number" ? prev : 0, UPLOAD_SHARE + Math.round(((100 - UPLOAD_SHARE) * processed) / (total || 1))))),
    done: () => {
      setValue("done");
      timer.current = setTimeout(() => setValue(null), 4000);
    },
    reset: () => setValue(null),
  };
}

const label = (value, idle) => {
  if (value === "done") return "Done ✓ 100%";
  if (typeof value === "number") return `Uploading ${value}%`;
  return idle;
};

/** The submit button of a bulk import, showing the upload percentage inside it. */
export default function BulkImportButton({ progress, disabled, className = "", idle = "Upload & Import" }) {
  const { value } = progress;
  const busy = typeof value === "number";
  return (
    <button type="submit" disabled={disabled || busy} className={`relative overflow-hidden ${className}`}>
      {busy && (
        <span
          className={`absolute inset-y-0 left-0 bg-white/30 transition-[width] duration-200 `}
          style={{ width: `${value}%` }}
        />
      )}
      <span className="relative">{label(value, idle)}</span>
    </button>
  );
}
