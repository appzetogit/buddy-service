import { useEffect, useState } from "react";

const STATUS = {
  create: ["New", "bg-green-100 text-green-700"],
  update: ["Will update", "bg-blue-100 text-blue-700"],
  delete: ["Will DELETE", "bg-orange-100 text-orange-700"],
  error: ["Error", "bg-red-100 text-red-700"],
};

/**
 * Checks a bulk-upload excel as soon as it is picked (dryRun: nothing is saved) and shows every row in a table.
 * `field`/`value` carry the admin's selected restaurant or seller.
 */
export default function BulkFileCheck({ file, upload, field, value }) {
  const [state, setState] = useState(null);
  const [filterMode, setFilterMode] = useState("all"); // "all" | "errors" | "duplicates"

  useEffect(() => {
    setFilterMode("all");
    if (!file || (field && !value)) {
      setState(null);
      return undefined;
    }
    let stale = false;
    const data = new FormData();
    data.append("dryRun", "true");
    if (field) data.append(field, value);
    data.append("file", file);
    setState({ loading: true });
    upload(data)
      .then((res) => !stale && setState({ result: res?.data?.data || res?.data?.result || {} }))
      .catch((error) => !stale && setState({ error: error.response?.data?.message || "Could not check the file" }));
    return () => {
      stale = true;
    };
    // `upload` is a stable api method; re-check only when the file or target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, value]);

  if (!state) return null;
  if (state.loading) return <p className="text-xs text-gray-500">Checking your file (rows and image links)…</p>;
  if (state.error) return <p className="text-xs text-red-600" role="alert">{state.error}</p>;

  const { rows = [], failed = [], newCategories = [], totalRows = 0 } = state.result;
  const count = (action) => rows.filter((row) => row.action === action).length;
  const duplicateRows = rows.filter((row) => Boolean(row.duplicateOfRow));
  const dbUpdateCount = Math.max(0, count("update") - duplicateRows.length);
  const shown =
    filterMode === "errors"
      ? rows.filter((row) => row.action === "error")
      : filterMode === "duplicates"
        ? duplicateRows
        : rows;
  const isProduct = rows.some((row) => "stock" in row);

  return (
    <div className="border border-gray-200 rounded-lg text-xs divide-y divide-gray-100 text-left" role="status">
      <div className="px-3 py-2 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-gray-700">
          File check: {totalRows} rows — {count("create")} new, {dbUpdateCount} will update, {duplicateRows.length} duplicate in file, {count("delete")} will be deleted, {failed.length} with errors
        </span>
        <div className="flex items-center gap-3">
          {duplicateRows.length > 0 && (
            <label className="flex items-center gap-1 cursor-pointer text-amber-700 font-medium">
              <input
                type="checkbox"
                checked={filterMode === "duplicates"}
                onChange={(e) => setFilterMode(e.target.checked ? "duplicates" : "all")}
              />
              Show duplicates only ({duplicateRows.length})
            </label>
          )}
          {failed.length > 0 && (
            <label className="flex items-center gap-1 cursor-pointer text-gray-600">
              <input
                type="checkbox"
                checked={filterMode === "errors"}
                onChange={(e) => setFilterMode(e.target.checked ? "errors" : "all")}
              />
              Show errors only
            </label>
          )}
        </div>
      </div>

      {newCategories.length > 0 && (
        <div className="px-3 py-2 bg-amber-50 text-amber-800">
          <b>New categories:</b> {newCategories.join(", ")}. Check the spelling.{" "}
          {field ? "They will be added when you import." : "They will be sent to admin for approval when you import."}
        </div>
      )}

      {(duplicateRows.length > 0 || dbUpdateCount > 0) && (
        <div className="px-3 py-2 bg-blue-50 text-blue-800 space-y-0.5">
          {duplicateRows.length > 0 && (
            <p>
              <b>{duplicateRows.length} duplicate row(s) in this Excel</b> (same <b>Name + Category</b> as an earlier row:{" "}
              {duplicateRows.slice(0, 5).map((r) => `Row ${r.row}→${r.duplicateOfRow}`).join(", ")}
              {duplicateRows.length > 5 ? ", ..." : ""}) — they will update instead of creating extra items.
            </p>
          )}
          {dbUpdateCount > 0 && (
            <p>
              <b>{dbUpdateCount} row(s)</b> already exist in this restaurant and will be updated (<b>{count("create")}</b> new items will be added).
            </p>
          )}
        </div>
      )}

      <div className="max-h-96 overflow-auto">
        <table className="w-full min-w-[640px] border-collapse">
          <thead className="sticky top-0 bg-white shadow-sm text-gray-500">
            <tr>
              {["Row", "Image", "Name", "Category", isProduct ? "Stock" : "Type", "Price / Variants", "Status"].map((h) => (
                <th key={h} className="px-2 py-2 text-left font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const [label, colour] = STATUS[row.action] || STATUS.error;
              return (
                <tr key={row.row} className={`border-t border-gray-100 align-top ${row.action === "error" ? "bg-red-50" : ""}`}>
                  <td className="px-2 py-2 text-gray-500">{row.row}</td>
                  <td className="px-2 py-2">
                    {/^https?:\/\//i.test(row.image) ? (
                      <img src={row.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-9 w-9 rounded object-cover" />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-2 py-2 text-gray-900 break-words max-w-[180px]">
                    {row.name || "—"}
                    {(row.restaurant || row.seller) && <span className="block text-[10px] text-gray-500">{row.restaurant || row.seller}</span>}
                  </td>
                  <td className="px-2 py-2 text-gray-700 break-words max-w-[200px]">
                    {row.category || "—"}
                    {row.newCategory && <span className="ml-1 rounded bg-amber-100 px-1 text-amber-800">new</span>}
                  </td>
                  <td className="px-2 py-2 text-gray-700">{(isProduct ? row.stock : row.foodType) || "—"}</td>
                  <td className="px-2 py-2 text-gray-700 break-words max-w-[180px]">{row.price || "—"}</td>
                  <td className="px-2 py-2 max-w-[260px]">
                    <span className={`rounded px-1.5 py-0.5 font-medium ${colour}`}>{label}</span>
                    {row.note && (
                      <p className="mt-1 text-[11px] text-blue-700">{row.note}</p>
                    )}
                    {row.errors?.map((error) => (
                      <p key={error} className="mt-1 text-red-600">{error}</p>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className={`px-3 py-2 ${failed.length ? "text-gray-500" : "text-green-700"}`}>
        {failed.length
          ? "Fix these rows in the excel and choose the file again. If you import now, rows with errors are skipped."
          : "No problems found. You can import now."}
      </div>
    </div>
  );
}
