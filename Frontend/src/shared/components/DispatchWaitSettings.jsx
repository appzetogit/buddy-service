import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { toast } from "sonner";

const errorText = (error) => error.response?.data?.message || error.message || "Something went wrong";

/**
 * Admin: how long a driver is searched for, and the "all drivers busy - queue my order" option.
 * `showFoodTime` is Food only; Marketplace keeps its own time in its Fee Settings (noRiderCancelMinutes).
 */
export default function DispatchWaitSettings({ api, showFoodTime, embedded = false }) {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get().then((res) => setForm(res.data?.data?.settings)).catch((e) => toast.error(errorText(e)));
  }, [api]);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const res = await api.save(form);
      setForm(res.data?.data?.settings || form);
      toast.success("Saved");
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  if (!form) return <div className="p-6 text-sm text-slate-500">Loading...</div>;
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const input = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";

  return (
    <form onSubmit={save} className={embedded ? "max-w-xl space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm" : "mx-auto max-w-xl space-y-5 p-6"}>
      <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Clock className="h-5 w-5" /> Driver search time</h1>

      {showFoodTime ? (
        <label className="block text-sm font-medium text-slate-700">
          Cancel the order if no driver accepts within (minutes)
          <input type="number" min={1} max={120} className={input} value={form.foodNoDriverMinutes}
            onChange={(e) => set("foodNoDriverMinutes", e.target.value)} />
        </label>
      ) : (
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          The normal no-driver cancel time of Marketplace orders is in Fee Settings ("No rider cancel minutes").
        </p>
      )}

      <div className="space-y-3 rounded-xl border border-slate-200 p-4">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
          <input type="checkbox" checked={form.queueEnabled} onChange={(e) => set("queueEnabled", e.target.checked)} />
          When all drivers are busy, let the customer queue the order
        </label>
        <p className="text-xs text-slate-500">
          The customer sees "all drivers are busy" at checkout and can place the order anyway. It keeps looking for a driver
          and goes to the first one who is free. If nobody takes it in time, it is cancelled and refunded.
        </p>
        <label className="block text-sm font-medium text-slate-700">
          A queued order waits for a driver up to (minutes)
          <input type="number" min={10} max={360} className={input} value={form.queueMaxMinutes}
            onChange={(e) => set("queueMaxMinutes", e.target.value)} />
        </label>
      </div>

      <button disabled={saving} className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">
        {saving ? "Saving..." : "Save"}
      </button>
    </form>
  );
}
