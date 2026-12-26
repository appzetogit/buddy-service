import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Store } from "lucide-react";
import { toast } from "sonner";
import { sellerApi } from "../services/sellerApi";

const BADGE = { approved: "bg-green-100 text-green-700", pending: "bg-amber-100 text-amber-700", rejected: "bg-red-100 text-red-700", draft: "bg-slate-100 text-slate-600" };

/** All outlets of this owner: on/off, open (switch), fix a rejected one, remove, copy products. */
export default function ManageOutlets() {
  const navigate = useNavigate();
  const [outlets, setOutlets] = useState([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    sellerApi.getOutlets().then((res) => setOutlets(res?.data?.result?.outlets || [])).catch(() => toast.error("Could not load outlets"));
  }, []);
  useEffect(load, [load]);

  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); load(); }
    catch (e) { toast.error(e?.response?.data?.message || "Something went wrong"); }
    finally { setBusy(false); }
  };

  const approved = outlets.filter((o) => o.status === "approved");

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 pb-12">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black text-slate-900"><Store className="h-6 w-6 text-green-600" /> Outlets</h1>
          <p className="text-sm text-slate-500">{outlets.length} outlet{outlets.length === 1 ? "" : "s"} under your login. Orders of all outlets come in one list.</p>
        </div>
        <button onClick={() => navigate("/seller/outlets/add")} className="flex items-center gap-1 rounded-xl bg-green-600 px-3 py-2 text-xs font-black text-white"><Plus className="h-4 w-4" /> Add outlet</button>
      </div>
      {outlets.length === 1 && (
        <div className="rounded-2xl border border-dashed border-green-300 bg-green-50/60 p-4 text-sm text-green-800">
          Have more shops at the same place? Tap <b>Add outlet</b> to add one or many. Each gets its own name, picture, hours, business categories, products and stock.
        </div>
      )}
      {approved.length > 1 && (
        <div className="flex gap-2">
          <button disabled={busy} onClick={() => run(() => sellerApi.setAllOutletsAvailability(false), "All outlets closed")} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold">Close all</button>
          <button disabled={busy} onClick={() => run(() => sellerApi.setAllOutletsAvailability(true), "All outlets open")} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold">Open all</button>
        </div>
      )}

      {outlets.map((o) => (
        <div key={o.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start gap-3">
            {o.shopImage ? <img src={o.shopImage} alt="" className="h-14 w-14 rounded-xl object-cover" /> : <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-slate-100"><Store className="h-5 w-5 text-slate-400" /></div>}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-black text-slate-900">{o.name}</span>
                {o.isMain && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">Main</span>}
                {o.isActive && <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-700">Working in this</span>}
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${BADGE[o.status] || BADGE.draft}`}>{o.status}</span>
              </div>
              {o.address && <div className="truncate text-[11px] text-slate-500">{o.address}</div>}
              {o.status === "rejected" && o.rejectionReason && <div className="mt-1 text-[11px] text-red-600">Reason: {o.rejectionReason}</div>}
            </div>
            {o.status === "approved" && (
              <button disabled={busy} onClick={() => run(() => sellerApi.setOutletAvailability(o.id, !o.isAcceptingOrders))} className={`rounded-full px-3 py-1 text-[11px] font-black ${o.isAcceptingOrders ? "bg-green-600 text-white" : "bg-slate-200 text-slate-600"}`}>{o.isAcceptingOrders ? "ON" : "OFF"}</button>
            )}
          </div>
          {o.status !== "approved" && !o.isMain && (
            <div className="mt-2 flex gap-2">
              <button onClick={() => navigate(`/seller/outlets/${o.id}/edit`)} className="rounded-lg bg-green-600 px-3 py-1.5 text-[11px] font-black text-white">{o.status === "rejected" ? "Fix & send again" : "Edit"}</button>
              <button disabled={busy} onClick={() => window.confirm("Remove this outlet?") && run(() => sellerApi.removeOutlet(o.id), "Outlet removed")} className="rounded-lg border border-red-200 px-3 py-1.5 text-[11px] font-black text-red-600">Remove</button>
            </div>
          )}
        </div>
      ))}

      {approved.length > 1 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-sm font-black text-slate-900">Copy products to another outlet</div>
          <p className="mb-2 text-[11px] text-slate-500">Products are copied with stock 0 (set stock for the new outlet after). Products with the same name are skipped.</p>
          <div className="grid grid-cols-2 gap-2">
            <select value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-xl border border-slate-200 px-2 py-2 text-xs"><option value="">Copy from</option>{approved.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            <select value={to} onChange={(e) => setTo(e.target.value)} className="rounded-xl border border-slate-200 px-2 py-2 text-xs"><option value="">Copy to</option>{approved.filter((o) => o.id !== from).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          </div>
          <button disabled={busy || !from || !to} onClick={() => run(async () => { const r = await sellerApi.copyOutletCatalog(from, to); toast.success(`${r?.data?.result?.copied ?? 0} products copied`); })} className="mt-2 rounded-xl bg-green-600 px-4 py-2 text-xs font-black text-white disabled:opacity-50">Copy</button>
        </div>
      )}
    </div>
  );
}
