import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { toast } from "sonner";

const errorText = (error) => error.response?.data?.message || error.message || "Something went wrong";

/** Moves `id` to 1-based `position` in the list (adding it if it is not there). */
export const placeAt = (ids, id, position) => {
  const rest = ids.filter((x) => x !== id);
  const index = Math.min(Math.max(Math.trunc(position) || 1, 1), rest.length + 1) - 1;
  return [...rest.slice(0, index), id, ...rest.slice(index)];
};

function Thumb({ src }) {
  return src ? (
    <img src={src} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
  ) : (
    <div className="h-10 w-10 shrink-0 rounded-lg bg-gray-100" />
  );
}

/**
 * Admin sets which items the customer sees first.
 * `tabs`: [{ key, label, parents: [{ type, label, optional? }] }] - `parents` are the dropdowns that narrow the list.
 * `api`: { list(params), save(body) }.
 */
export default function DisplayOrderManager({ tabs, api }) {
  const [tabKey, setTabKey] = useState(tabs[0].key);
  const tab = tabs.find((t) => t.key === tabKey);
  const [parents, setParents] = useState([]); // chosen id per dropdown
  const [options, setOptions] = useState([]); // options per dropdown
  const [items, setItems] = useState([]);
  const [order, setOrder] = useState([]);
  const [saved, setSaved] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const parentId = [...parents].reverse().find(Boolean) || "";
  const ready = (tab.parents || []).every((p, i) => p.optional || parents[i]);

  const fetchItems = async (type, parent) => {
    const res = await api.list({ type, ...(parent ? { parentId: parent } : {}) });
    return res.data?.data?.items || [];
  };

  useEffect(() => {
    let stale = false;
    (tab.parents || []).forEach((parent, i) => {
      if (i && !parents[i - 1]) return;
      fetchItems(parent.type, i ? parents[i - 1] : "")
        .then((list) => !stale && setOptions((prev) => Object.assign([...prev], { [i]: list })))
        .catch((error) => toast.error(errorText(error)));
    });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabKey, parents.join(",")]);

  useEffect(() => {
    let stale = false;
    setItems([]);
    setOrder([]);
    setSaved("");
    if (!ready) return undefined;
    setLoading(true);
    fetchItems(tab.key, parentId)
      .then((list) => {
        if (stale) return;
        const ids = list.filter((x) => x.position).sort((a, b) => a.position - b.position).map((x) => x.id);
        setItems(list);
        setOrder(ids);
        setSaved(ids.join(","));
      })
      .catch((error) => !stale && toast.error(errorText(error)))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabKey, parentId, ready]);

  const dirty = order.join(",") !== saved;
  const discardOk = () => !dirty || window.confirm("You have unsaved positions. Leave without saving?");

  const chooseTab = (key) => {
    if (key === tabKey || !discardOk()) return;
    setTabKey(key);
    setParents([]);
    setOptions([]);
    setSearch("");
  };

  const chooseParent = (index, id) => {
    if (!discardOk()) return;
    setParents((prev) => [...prev.slice(0, index), id]);
    setOptions((prev) => prev.slice(0, index + 1));
    setSearch("");
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.save({ type: tab.key, parentId: parentId || undefined, ids: order });
      setSaved(order.join(","));
      toast.success("Positions saved. Customers see the new order within a minute.");
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const byId = new Map(items.map((x) => [x.id, x]));
  const term = search.trim().toLowerCase();
  const others = items.filter((x) => !order.includes(x.id) && `${x.name} ${x.note}`.toLowerCase().includes(term));

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Display Order</h1>
        <p className="text-sm text-gray-500">
          Give positions to choose what customers see first. Items without a position come after them, as before.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={t.key === tabKey}
            onClick={() => chooseTab(t.key)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${t.key === tabKey ? "bg-green-600 text-white" : "border border-gray-300 bg-white text-gray-700"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {(tab.parents || []).map((parent, i) =>
        i && !parents[i - 1] ? null : (
          <label key={`${tabKey}-${parent.label}`} className="block max-w-md text-sm font-medium text-gray-700">
            {parent.label}
            <select
              value={parents[i] || ""}
              onChange={(e) => chooseParent(i, e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2"
            >
              <option value="">{parent.optional ? "— All at this level —" : "— Select —"}</option>
              {(options[i] || []).map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </label>
        ),
      )}

      {!ready ? null : loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-gray-200 bg-white">
            <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
              <h2 className="font-semibold text-gray-900">Positions ({order.length})</h2>
              <button type="button" onClick={save} disabled={!dirty || saving} className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
                {saving ? "Saving…" : "Save positions"}
              </button>
            </div>
            <div className="max-h-[60vh] divide-y divide-gray-100 overflow-auto">
              {order.map((id, index) => {
                const item = byId.get(id);
                if (!item) return null;
                return (
                  <div key={id} className="flex items-center gap-2 px-3 py-2">
                    <input
                      key={index}
                      type="number"
                      min="1"
                      max={order.length}
                      defaultValue={index + 1}
                      aria-label={`Position of ${item.name}`}
                      onBlur={(e) => setOrder((prev) => placeAt(prev, id, Number(e.target.value)))}
                      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      className="w-14 rounded-lg border border-gray-300 px-2 py-1 text-center text-sm"
                    />
                    <Thumb src={item.image} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-900">{item.name}</p>
                      <p className="truncate text-xs text-gray-500">{item.note}</p>
                    </div>
                    <button type="button" aria-label={`Move ${item.name} up`} disabled={!index} onClick={() => setOrder((prev) => placeAt(prev, id, index))} className="rounded p-1.5 text-gray-600 hover:bg-gray-100 disabled:opacity-30">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button type="button" aria-label={`Move ${item.name} down`} disabled={index === order.length - 1} onClick={() => setOrder((prev) => placeAt(prev, id, index + 2))} className="rounded p-1.5 text-gray-600 hover:bg-gray-100 disabled:opacity-30">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button type="button" aria-label={`Remove position of ${item.name}`} onClick={() => setOrder((prev) => prev.filter((x) => x !== id))} className="rounded p-1.5 text-red-600 hover:bg-red-50">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
              {!order.length && <p className="px-4 py-6 text-center text-sm text-gray-500">No positions yet. Add items from the other list.</p>}
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white">
            <div className="border-b border-gray-200 px-4 py-3">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search to add…"
                aria-label="Search items to add"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="max-h-[60vh] divide-y divide-gray-100 overflow-auto">
              {others.slice(0, 200).map((item) => (
                <div key={item.id} className="flex items-center gap-2 px-3 py-2">
                  <Thumb src={item.image} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900">{item.name}</p>
                    <p className="truncate text-xs text-gray-500">{item.note}</p>
                  </div>
                  <button type="button" onClick={() => setOrder((prev) => [...prev, item.id])} className="rounded-lg border border-green-600 px-3 py-1.5 text-xs font-semibold text-green-700">
                    Add
                  </button>
                </div>
              ))}
              {!others.length && <p className="px-4 py-6 text-center text-sm text-gray-500">Nothing to add.</p>}
              {others.length > 200 && <p className="px-4 py-2 text-xs text-gray-500">Showing 200 of {others.length}. Search to find the rest.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
