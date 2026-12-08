import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { adminApi } from "../services/adminApi";

/** Categories that sellers added through bulk upload and that are waiting for approval. */
export default function PendingSellerCategories({ onChange }) {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getCategories({ approvalStatus: "pending", flat: true, limit: 500 });
      const data = res?.data;
      setItems(data?.result?.items || data?.results || data?.result || []);
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (item, approve) => {
    const id = item._id || item.id;
    const data = new FormData();
    data.append("approvalStatus", approve ? "approved" : "rejected");
    data.append("status", approve ? "active" : "inactive");
    setBusy(id);
    try {
      await adminApi.updateCategory(id, data);
      toast.success(`"${item.name}" ${approve ? "approved" : "rejected"}`);
      await load();
      onChange?.();
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not update the category");
    } finally {
      setBusy("");
    }
  };

  if (!items.length) return null;

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <h2 className="text-sm font-semibold text-amber-900">Waiting for approval ({items.length})</h2>
      <p className="text-xs text-amber-800">Added by sellers in bulk upload. Their products stay hidden until you approve.</p>
      <div className="mt-2 max-h-64 overflow-auto divide-y divide-amber-100">
        {items.map((item) => {
          const id = item._id || item.id;
          return (
            <div key={id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="break-all text-gray-900">
                {item.name} <span className="text-xs text-gray-500">({item.type})</span>
              </span>
              <span className="flex shrink-0 gap-2">
                <button type="button" disabled={busy === id} onClick={() => decide(item, true)} className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                  Approve
                </button>
                <button type="button" disabled={busy === id} onClick={() => decide(item, false)} className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 disabled:opacity-50">
                  Reject
                </button>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
