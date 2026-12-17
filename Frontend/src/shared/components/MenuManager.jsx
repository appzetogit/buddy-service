import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const same = (a, b) => String(a ?? "") === String(b ?? "");

/**
 * Menu Manager used by Food (restaurant) and Marketplace (seller) admin.
 * Left: categories of the picked restaurant/seller. Right: items with price, stock and on/off.
 * "Bulk Update" turns the price (and stock) cells into inputs and saves only the changed rows.
 * Page-specific bits come in as props, so both modules share this screen.
 */
export default function MenuManager({
  title, subtitle, sourceLabel, loadSources, loadItems, saveChanges, fetchFile,
  fileBase, uploadPath, addPath, showSalePrice = false, showStock = false,
}) {
  const navigate = useNavigate();
  const [sources, setSources] = useState([]);
  const [sourceId, setSourceId] = useState("");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    loadSources().then(setSources).catch(() => toast.error(`Failed to load ${sourceLabel.toLowerCase()}s`));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const close = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const reload = async (id = sourceId) => {
    if (!id) { setItems([]); return; }
    setLoading(true);
    try { setItems(await loadItems(id)); } catch { toast.error("Failed to load items"); } finally { setLoading(false); }
  };

  const pickSource = (id) => {
    setSourceId(id); setCategory("all"); setSearch(""); setEditing(false); setDraft({});
    reload(id);
  };

  const categories = useMemo(() => {
    const map = new Map();
    items.forEach((i) => map.set(i.category || "Uncategorised", (map.get(i.category || "Uncategorised") || 0) + 1));
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((i) => (category === "all" || (i.category || "Uncategorised") === category)
      && (!term || i.name.toLowerCase().includes(term)));
  }, [items, category, search]);

  const setCell = (id, field, value) => setDraft((d) => ({ ...d, [id]: { ...d[id], [field]: value } }));
  const cellValue = (item, field) => (draft[item.id]?.[field] !== undefined ? draft[item.id][field] : item[field] ?? "");

  const changes = useMemo(() => {
    const out = [];
    for (const item of items) {
      const d = draft[item.id];
      if (!d) continue;
      const row = { id: item.id };
      for (const f of ["price", "salePrice", "stock"]) {
        if (d[f] !== undefined && !same(d[f], item[f] ?? "")) row[f] = d[f];
      }
      if (Object.keys(row).length > 1) out.push(row);
    }
    return out;
  }, [draft, items]);

  const report = (res, okText) => {
    const { updated = 0, failed = [] } = res || {};
    if (updated) toast.success(`${updated} ${okText}`);
    failed.slice(0, 3).forEach((f) => toast.error(`${items.find((i) => i.id === f.id)?.name || f.id}: ${f.reason}`));
    if (failed.length > 3) toast.error(`${failed.length - 3} more could not be updated`);
  };

  const save = async () => {
    if (!changes.length) { setEditing(false); return; }
    setSaving(true);
    try {
      report(await saveChanges(sourceId, changes), "items updated");
      setEditing(false); setDraft({});
      await reload();
    } catch (e) {
      toast.error(e?.response?.data?.message || "Failed to save changes");
    } finally { setSaving(false); }
  };

  const toggle = async (item) => {
    const next = !item.active;
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, active: next } : i)));
    try {
      const res = await saveChanges(sourceId, [{ id: item.id, active: next }]);
      if (res?.failed?.length) throw new Error(res.failed[0].reason);
    } catch (e) {
      setItems((list) => list.map((i) => (i.id === item.id ? { ...i, active: !next } : i)));
      toast.error(e?.message || "Failed to change status");
    }
  };

  const download = async (existing) => {
    setMenuOpen(false);
    if (!sourceId) return toast.error(`Select a ${sourceLabel.toLowerCase()} first`);
    try {
      const res = await fetchFile(sourceId, existing);
      const url = URL.createObjectURL(new Blob([res.data], { type: XLSX }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${existing ? "current-" : ""}${fileBase}-${sources.find((s) => s.id === sourceId)?.label || "list"}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch { toast.error("Download failed"); }
  };

  const money = (v) => (v === "" || v == null ? "-" : `₹${v}`);
  const gridCols = showSalePrice || showStock ? "grid-cols-[1fr_90px_90px_80px_70px]" : "grid-cols-[1fr_110px_70px]";

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div className="bg-white rounded-2xl border border-gray-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-gray-900">{title}</h1>
            <p className="text-sm text-gray-500">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative" ref={menuRef}>
              <button type="button" onClick={() => setMenuOpen((o) => !o)} className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium hover:bg-gray-50">
                Bulk Import ▾
              </button>
              {menuOpen && (
                <div className="absolute right-0 mt-1 w-60 bg-white border border-gray-200 rounded-lg shadow-lg z-20 text-sm">
                  <button type="button" className="block w-full text-left px-4 py-2.5 hover:bg-gray-50" onClick={() => download(false)}>Download empty template</button>
                  <button type="button" className="block w-full text-left px-4 py-2.5 hover:bg-gray-50" onClick={() => download(true)}>Download existing items (to update)</button>
                  <button type="button" className="block w-full text-left px-4 py-2.5 hover:bg-gray-50" onClick={() => navigate(uploadPath)}>Upload Excel</button>
                </div>
              )}
            </div>
            {addPath && (
              <button type="button" onClick={() => navigate(addPath)} className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700">+ Add Item</button>
            )}
          </div>
        </div>
        <select value={sourceId} onChange={(e) => pickSource(e.target.value)} className="mt-4 w-full max-w-sm border border-gray-300 rounded-lg px-3 py-2.5 text-sm">
          <option value="">Select {sourceLabel.toLowerCase()}…</option>
          {sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>

      {!sourceId ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center text-sm text-gray-500">Select a {sourceLabel.toLowerCase()} to manage its menu.</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-4 h-fit">
            <h2 className="text-xs font-bold tracking-wider text-gray-500 mb-3">CATEGORIES</h2>
            <button type="button" onClick={() => setCategory("all")} className={`w-full flex justify-between px-3 py-2.5 rounded-lg text-sm mb-1 ${category === "all" ? "bg-red-50 text-red-700 font-semibold" : "hover:bg-gray-50"}`}>
              <span>All items</span><span className="text-gray-400">{items.length}</span>
            </button>
            {categories.map(([name, n]) => (
              <button key={name} type="button" onClick={() => setCategory(name)} className={`w-full flex justify-between gap-2 px-3 py-2.5 rounded-lg text-sm mb-1 text-left ${category === name ? "bg-red-50 text-red-700 font-semibold" : "hover:bg-gray-50"}`}>
                <span className="truncate">{name}</span><span className="text-gray-400">{n}</span>
              </button>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2 className="text-xs font-bold tracking-wider text-gray-500">ITEMS <span className="ml-1 px-2 py-0.5 rounded-full bg-red-600 text-white">{visible.length}</span></h2>
              {editing ? (
                <div className="flex gap-2">
                  <button type="button" disabled={saving} onClick={() => { setEditing(false); setDraft({}); }} className="px-3 py-2 rounded-lg border border-gray-300 text-sm">Cancel</button>
                  <button type="button" disabled={saving} onClick={save} className="px-3 py-2 rounded-lg bg-green-600 text-white text-sm font-semibold disabled:opacity-50">
                    {saving ? "Saving…" : `Save${changes.length ? ` (${changes.length})` : ""}`}
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setEditing(true)} className="px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium hover:bg-gray-50">Bulk Update</button>
              )}
            </div>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items by name…" className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm mb-3" />

            <div className={`grid ${gridCols} gap-2 px-2 py-2 text-[11px] font-bold tracking-wider text-gray-500 border-b border-gray-100`}>
              <span>ITEM NAME</span><span>PRICE</span>
              {showSalePrice && <span>SALE</span>}
              {showStock ? <span>STOCK</span> : null}
              <span>STATUS</span>
            </div>
            {loading ? <p className="p-6 text-sm text-gray-500">Loading…</p> : visible.length === 0 ? (
              <p className="p-6 text-sm text-gray-500">No items.</p>
            ) : visible.map((item) => (
              <div key={item.id} className={`grid ${gridCols} gap-2 items-center px-2 py-3 border-b border-gray-50`}>
                <div className="flex items-center gap-2 min-w-0">
                  {item.vegType && <span className={`w-3 h-3 border ${item.vegType === "Veg" ? "border-green-600" : "border-red-600"} flex items-center justify-center shrink-0`}><span className={`w-1.5 h-1.5 rounded-full ${item.vegType === "Veg" ? "bg-green-600" : "bg-red-600"}`} /></span>}
                  <span className="text-sm font-medium truncate">{item.name}</span>
                  {item.locked && <span className="text-[10px] text-gray-400 shrink-0">variants</span>}
                </div>
                {["price", ...(showSalePrice ? ["salePrice"] : []), ...(showStock ? ["stock"] : [])].map((f) => (
                  editing && !item.locked ? (
                    <input key={f} type="number" min="0" value={cellValue(item, f)} onChange={(e) => setCell(item.id, f, e.target.value)}
                      className={`w-full border rounded-md px-2 py-1.5 text-sm ${draft[item.id]?.[f] !== undefined && !same(draft[item.id][f], item[f] ?? "") ? "border-amber-400 bg-amber-50" : "border-gray-300"}`} />
                  ) : (
                    <span key={f} className="text-sm">{f === "stock" ? (item.stock ?? "-") : money(item[f] || (f === "price" ? item[f] : ""))}</span>
                  )
                ))}
                <button type="button" onClick={() => toggle(item)} aria-label="toggle status" className={`w-11 h-6 rounded-full relative transition-colors ${item.active ? "bg-green-700" : "bg-gray-300"}`}>
                  <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${item.active ? "left-[22px]" : "left-0.5"}`} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
