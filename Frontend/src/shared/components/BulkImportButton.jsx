import { useEffect, useRef, useState } from "react";

/**
 * Progress of one bulk import. value: null (idle), 0-100 (bytes sent), "done".
 * Only the upload is measurable; once 100% is sent the server is still working, which the button says.
 */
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
    onUploadProgress: (e) => setValue(e.total ? Math.round((e.loaded * 100) / e.total) : 0),
    done: () => {
      setValue("done");
      timer.current = setTimeout(() => setValue(null), 4000);
    },
    reset: () => setValue(null),
  };
}

const label = (value, idle) => {
  if (value === "done") return "Done ✓ 100%";
  if (value === 100) return "Uploaded 100% · Processing, please wait…";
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
          className={`absolute inset-y-0 left-0 bg-white/30 transition-[width] duration-200 ${value === 100 ? "animate-pulse" : ""}`}
          style={{ width: `${value}%` }}
        />
      )}
      <span className="relative">{label(value, idle)}</span>
    </button>
  );
}
