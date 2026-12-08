import { useState } from "react";
import { FileSpreadsheet, UploadCloud } from "lucide-react";

/** Upload box for the bulk-upload excel: click or drag a file; shows which file is chosen. */
export default function ExcelFilePicker({ file, onSelect, disabled }) {
  const [dragging, setDragging] = useState(false);

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const dropped = e.dataTransfer.files?.[0];
        if (!disabled && dropped && /\.xlsx?$/i.test(dropped.name)) onSelect(dropped);
      }}
      className={`flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition focus-within:ring-2 focus-within:ring-green-500 ${
        dragging || file ? "border-green-500 bg-green-50" : "border-gray-300 bg-gray-50 hover:border-green-500 hover:bg-green-50"
      } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      {file ? <FileSpreadsheet className="h-9 w-9 text-green-600" /> : <UploadCloud className="h-9 w-9 text-green-600" />}
      <span className="max-w-full break-all text-sm font-semibold text-gray-900">
        {file ? file.name : "Upload your filled Excel file"}
      </span>
      <span className="text-xs text-gray-500">
        {file ? `${Math.max(1, Math.round(file.size / 1024))} KB` : "Drag and drop it here, or click to browse (.xlsx)"}
      </span>
      <span className="mt-1 rounded-lg bg-green-600 px-4 py-2 text-xs font-semibold text-white">
        {file ? "Change file" : "Choose Excel file"}
      </span>
      <input
        type="file"
        accept=".xlsx,.xls"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          const picked = e.target.files?.[0] || null;
          e.target.value = ""; // so picking the same (corrected) file again is noticed
          if (picked) onSelect(picked);
        }}
      />
    </label>
  );
}
