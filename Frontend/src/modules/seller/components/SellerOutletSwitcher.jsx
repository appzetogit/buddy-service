import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Store } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@core/context/AuthContext";
import { sellerApi } from "../services/sellerApi";

/** Owner with several outlets: switch the outlet the panel works in (products, stock, profile). Orders of all outlets stay in one list. */
export default function SellerOutletSwitcher() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [outlets, setOutlets] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    sellerApi.getOutlets().then((res) => {
      if (!alive) return;
      const list = res?.data?.result?.outlets || [];
      setOutlets(list);
      const before = localStorage.getItem("seller_outlet_count");
      localStorage.setItem("seller_outlet_count", String(list.length || 1));
      // The order list is built from this count: reload once when it first becomes more than one.
      if (list.length > 1 && !(Number(before) > 1)) window.location.reload();
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  if (outlets.length < 2) return null;
  const active = outlets.find((o) => o.isActive);

  const pick = async (o) => {
    setOpen(false);
    if (o.isActive) return;
    try {
      const res = await sellerApi.switchOutlet(o.id);
      const d = res?.data?.result || {};
      if (d.refreshToken) localStorage.setItem("seller_refreshToken", d.refreshToken);
      login({ ...d.seller, token: d.accessToken, role: "seller" });
      window.location.assign("/seller");
    } catch (e) {
      toast.error(e?.response?.data?.message || "Could not switch outlet");
    }
  };

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex max-w-[160px] items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2.5 py-1.5 text-xs font-bold text-green-700">
        <Store className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{active?.name || "Outlet"}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
      </button>
      {open && (
        <div className="absolute right-0 z-[120] mt-2 w-64 rounded-2xl border border-gray-200 bg-white p-1.5 shadow-xl">
          {outlets.map((o) => (
            <button key={o.id} type="button" disabled={o.status !== "approved"} onClick={() => pick(o)} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm disabled:opacity-60 ${o.isActive ? "bg-green-50 font-bold text-green-700" : "text-gray-800 hover:bg-gray-50"}`}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${o.status !== "approved" ? "bg-amber-400" : o.isAcceptingOrders ? "bg-green-500" : "bg-gray-400"}`} />
              <span className="min-w-0 flex-1 truncate">{o.name}</span>
              {o.status !== "approved" && <span className="text-[10px] text-amber-600">{o.status === "rejected" ? "rejected" : "pending"}</span>}
            </button>
          ))}
          <button type="button" onClick={() => { setOpen(false); navigate("/seller/outlets"); }} className="mt-1 w-full rounded-xl border-t border-gray-100 px-3 py-2 text-left text-xs font-bold text-green-700 hover:bg-gray-50">
            Manage outlets
          </button>
        </div>
      )}
    </div>
  );
}
