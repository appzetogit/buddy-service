import { useCallback, useEffect, useState } from "react";
import { Star } from "lucide-react";
import { toast } from "sonner";

const errorText = (error) => error.response?.data?.message || error.message || "Something went wrong";

const FIELDS = [
  { key: "radiusKm", label: "Top riders within (km)", min: 1, max: 60, step: 1 },
  { key: "waitSeconds", label: "Their time to accept (seconds)", min: 15, max: 60, step: 5 },
  { key: "autoMinRating", label: "Auto top: rating at least (0 = off)", min: 0, max: 5, step: 0.1 },
  { key: "autoMinRatings", label: "Auto top: needs this many ratings", min: 1, max: 10000, step: 1 },
];

/** Admin: who the Top Rated riders are, and how they get Food and Marketplace orders first. */
export default function TopRidersManager({ api }) {
  const [form, setForm] = useState(null);
  const [riders, setRiders] = useState([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [onlyTop, setOnlyTop] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(
    async ({ keepForm = false } = {}) => {
      const res = await api.get({ search: search.trim() || undefined, only: onlyTop ? "top" : undefined });
      const data = res.data?.data || {};
      if (!keepForm) setForm((prev) => prev || data.settings);
      setRiders(data.riders || []);
      setTotal(data.total || 0);
    },
    [api, search, onlyTop],
  );

  useEffect(() => {
    const timer = setTimeout(() => load().catch((error) => toast.error(errorText(error))), 300);
    return () => clearTimeout(timer);
  }, [load]);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const res = await api.saveSettings(form);
      setForm(res.data?.data?.settings || form);
      await load({ keepForm: true });
      toast.success("Settings saved");
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (rider) => {
    setBusy(rider.id);
    try {
      await api.setRider(rider.id, !rider.topRated);
      setRiders((prev) => prev.map((r) => (r.id === rider.id ? { ...r, topRated: !rider.topRated } : r)));
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy("");
    }
  };

  if (!form) return <p className="p-6 text-sm text-gray-500">Loading…</p>;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Top Rated Riders</h1>
        <p className="text-sm text-gray-500">
          A new order goes to nearby Top Rated riders first. If none of them accepts in time, it goes to the other riders.
          One setting for Food and Marketplace.
        </p>
      </div>

      <form onSubmit={save} className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
        <label className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
          Give orders to Top Rated riders first
        </label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {FIELDS.map((f) => (
            <label key={f.key} className="text-xs font-semibold text-gray-600">
              {f.label}
              <input
                type="number"
                required
                min={f.min}
                max={f.max}
                step={f.step === 5 ? 1 : f.step}
                value={form[f.key]}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900"
              />
            </label>
          ))}
        </div>
        <button type="submit" disabled={saving} className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
          {saving ? "Saving…" : "Save settings"}
        </button>
      </form>

      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-200 px-4 py-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or phone…"
            aria-label="Search riders"
            className="min-w-[200px] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={onlyTop} onChange={(e) => setOnlyTop(e.target.checked)} />
            Only Top Rated
          </label>
        </div>
        <div className="max-h-[55vh] divide-y divide-gray-100 overflow-auto">
          {riders.map((rider) => (
            <div key={rider.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className={`h-2 w-2 rounded-full ${rider.online ? "bg-green-500" : "bg-gray-300"}`} title={rider.online ? "Online" : "Offline"} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-gray-900">{rider.name || "Unnamed"}</p>
                <p className="text-xs text-gray-500">{rider.phone} · {rider.online ? "Online" : "Offline"}</p>
              </div>
              <span className="flex items-center gap-1 text-sm text-gray-700">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                {rider.rating} <span className="text-xs text-gray-400">({rider.totalRatings})</span>
              </span>
              {rider.autoTop && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Top by rating</span>}
              <button
                type="button"
                disabled={busy === rider.id}
                aria-pressed={rider.topRated}
                onClick={() => toggle(rider)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${rider.topRated ? "bg-green-600 text-white" : "border border-gray-300 text-gray-700"}`}
              >
                {rider.topRated ? "Top Rated ✓" : "Make Top Rated"}
              </button>
            </div>
          ))}
          {!riders.length && <p className="px-4 py-6 text-center text-sm text-gray-500">No riders found.</p>}
        </div>
        {total > riders.length && <p className="px-4 py-2 text-xs text-gray-500">Showing {riders.length} of {total}. Search to find the rest.</p>}
      </div>
    </div>
  );
}
