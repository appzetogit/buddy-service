import React, { useMemo, useState } from "react";

const BADGE = {
  failed: "bg-red-100 text-red-700",
  updated: "bg-blue-100 text-blue-700",
  deleted: "bg-orange-100 text-orange-700",
  created: "bg-green-100 text-green-700",
};

const LABEL = {
  failed: "Skipped / Error",
  updated: "Updated (Not New)",
  deleted: "Deleted",
  created: "Created",
};

/**
 * Displays post-import bulk upload results with row numbers, item names,
 * and clear reasons for skipped/failed or duplicate/updated rows.
 */
export default function BulkImportResult({ result }) {
  const created = result?.created || [];
  const updated = result?.updated || [];
  const deleted = result?.deleted || [];
  const failed = result?.failed || [];
  const totalRows = result?.totalRows ?? created.length + updated.length + deleted.length + failed.length;

  const hasIssues = failed.length > 0 || updated.length > 0;
  const [tab, setTab] = useState(hasIssues ? "attention" : "all");

  const rows = useMemo(() => {
    const list = [
      ...failed.map((r) => ({
        key: `f-${r.row}-${r.name || ""}`,
        row: r.row,
        name: r.name || "—",
        type: "failed",
        reason: r.reason || "Skipped due to validation error",
      })),
      ...updated.map((r) => ({
        key: `u-${r.row}-${r.id || r.name || ""}`,
        row: r.row,
        name: r.name || "—",
        type: "updated",
        reason: r.reason || "Matched existing item",
      })),
      ...deleted.map((r) => ({
        key: `d-${r.row}-${r.id || r.name || ""}`,
        row: r.row,
        name: r.name || "—",
        type: "deleted",
        reason: "Deleted as requested",
      })),
      ...created.map((r) => ({
        key: `c-${r.row}-${r.id || r.name || ""}`,
        row: r.row,
        name: r.name || "—",
        type: "created",
        reason: "Added as new item",
      })),
    ];
    return list.sort((a, b) => (Number(a.row) || 0) - (Number(b.row) || 0));
  }, [created, updated, deleted, failed]);

  if (!result) return null;

  const filtered =
    tab === "attention"
      ? rows.filter((r) => r.type === "failed" || r.type === "updated")
      : tab === "all"
        ? rows
        : rows.filter((r) => r.type === tab);

  const tabs = [
    ...(hasIssues
      ? [{ id: "attention", label: `Skipped & Updated (${failed.length + updated.length})` }]
      : []),
    ...(failed.length > 0 ? [{ id: "failed", label: `Skipped / Errors (${failed.length})` }] : []),
    ...(updated.length > 0 ? [{ id: "updated", label: `Updated (${updated.length})` }] : []),
    { id: "created", label: `Created (${created.length})` },
    ...(deleted.length > 0 ? [{ id: "deleted", label: `Deleted (${deleted.length})` }] : []),
    { id: "all", label: `All (${rows.length})` },
  ];

  return (
    <div className="border border-gray-200 rounded-lg divide-y divide-gray-100 text-xs bg-white">
      <div className="px-3 py-2.5 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-medium">
          <span className="text-gray-700">Total: {totalRows}</span>
          <span className="px-2 py-0.5 rounded bg-green-100 text-green-700">{created.length} created</span>
          <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-700">{updated.length} updated</span>
          <span className={`px-2 py-0.5 rounded ${failed.length > 0 ? "bg-red-100 text-red-700" : "bg-gray-100 text-gray-600"}`}>
            {failed.length} skipped / failed
          </span>
          {deleted.length > 0 && (
            <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-700">{deleted.length} deleted</span>
          )}
        </div>
      </div>

      <div className="px-3 py-2 flex flex-wrap gap-1.5 bg-white">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              tab === t.id
                ? "bg-gray-900 text-white"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {updated.length > 0 && (tab === "attention" || tab === "updated" || tab === "all") && (
        <div className="px-3 py-2 bg-blue-50 text-blue-800">
          <b>Note:</b> {updated.length} row(s) matched an existing item or an earlier row in this Excel (same Name + Category) and updated it instead of creating a duplicate.
        </div>
      )}

      {failed.length > 0 && (tab === "attention" || tab === "failed" || tab === "all") && (
        <div className="px-3 py-2 bg-red-50 text-red-800">
          <b>Skipped:</b> {failed.length} row(s) were not added/updated due to errors. Check the exact Row number and Reason below.
        </div>
      )}

      <div className="max-h-96 overflow-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 bg-gray-50 text-gray-600 border-b border-gray-200">
            <tr>
              <th className="px-3 py-2 font-semibold w-20">Row #</th>
              <th className="px-3 py-2 font-semibold">Food Name</th>
              <th className="px-3 py-2 font-semibold w-36">Status</th>
              <th className="px-3 py-2 font-semibold">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-gray-500">
                  No items in this view.
                </td>
              </tr>
            ) : (
              filtered.map((item) => (
                <tr
                  key={item.key}
                  className={
                    item.type === "failed"
                      ? "bg-red-50/60"
                      : item.type === "updated"
                        ? "bg-blue-50/40"
                        : ""
                  }
                >
                  <td className="px-3 py-2 font-semibold text-gray-700 whitespace-nowrap">
                    Row {item.row}
                  </td>
                  <td className="px-3 py-2 text-gray-900 font-medium break-words max-w-[220px]">
                    {item.name}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span className={`px-2 py-0.5 rounded font-medium ${BADGE[item.type]}`}>
                      {LABEL[item.type]}
                    </span>
                  </td>
                  <td
                    className={`px-3 py-2 break-words ${
                      item.type === "failed"
                        ? "text-red-700 font-medium"
                        : item.type === "updated"
                          ? "text-blue-800"
                          : "text-gray-600"
                    }`}
                  >
                    {item.reason}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
