import { useEffect, useState } from "react";

/**
 * Checks a bulk-upload excel as soon as it is picked (dryRun: nothing is saved) and lists what is wrong in each row.
 * `field`/`value` carry the admin's selected restaurant or seller.
 */
export default function BulkFileCheck({ file, upload, field, value }) {
  const [state, setState] = useState(null);

  useEffect(() => {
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

  const { ok = [], failed = [], totalRows = 0 } = state.result;
  const updates = ok.filter((row) => row.action === "update").length;

  return (
    <div className="border border-gray-200 rounded-lg text-xs divide-y divide-gray-100" role="status">
      <div className="px-3 py-2 bg-gray-50 font-medium text-gray-700">
        File check: {totalRows} rows — {ok.length - updates} new, {updates} will update, {failed.length} with errors
      </div>
      <div className="max-h-64 overflow-auto divide-y divide-gray-100">
        {failed.map((row) => (
          <div key={row.row} className="px-3 py-2 text-red-600">
            Row {row.row}{row.name ? `: ${row.name}` : ""} — {row.reason}
          </div>
        ))}
        {!failed.length && <div className="px-3 py-2 text-green-700">No problems found. You can import now.</div>}
      </div>
      {failed.length > 0 && (
        <div className="px-3 py-2 text-gray-500">
          Fix these rows in the excel and choose the file again. If you import now, rows with errors are skipped.
        </div>
      )}
    </div>
  );
}
