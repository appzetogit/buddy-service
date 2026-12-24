import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@core/context/AuthContext";
import { getOrderSocket } from "@core/services/orderSocket";
import { sellerApi } from "../services/sellerApi";

/**
 * New-order ring + popup for the seller panel (same behaviour as the restaurant panel):
 * every order waiting for the seller is stacked in one popup, the ring repeats until all of
 * them are answered, and an order that was handled elsewhere (other tab / phone) drops out.
 * Mounted once for all seller pages; it only reads the socket and the orders list.
 */
const RING_SRC = "/food/new-order.mpeg";
const RING_EVERY_MS = 4500;
const RING_MAX_MS = 120000;
const POLL_MS = 30000;
const REJECT_REASONS = ["Out of stock", "Shop closed / busy", "Incorrect item pricing or weight", "Other"];
export const SELLER_ORDERS_REFRESH_EVENT = "seller-orders-refresh";

const money = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const keyOf = (o) => String(o?.orderId || o?.id || "");
const isDone = (s) => /confirm|accept|packed|prepar|ready|picked|out_for|deliver|cancel|reject/i.test(String(s || ""));

const fromSocket = (p = {}) => ({
  orderId: keyOf(p),
  items: Array.isArray(p.items) ? p.items : [],
  total: Number(p.pricing?.total ?? p.pricing?.subtotal ?? 0),
  note: p.note || "",
  scheduledAt: p.scheduledAt || null,
  expiresAt: p.ackExpiresAt || null,
  createdAt: p.createdAt || new Date().toISOString(),
});

const fromList = (o = {}) => ({
  orderId: keyOf(o),
  items: Array.isArray(o.items) ? o.items : [],
  total: Number(o.pricing?.receivable ?? o.pricing?.total ?? o.pricing?.subtotal ?? 0),
  note: o.note || "",
  customer: o.customer?.name || "",
  phone: o.customer?.phone || "",
  address: [o.address?.address, o.address?.landmark, o.address?.city].filter(Boolean).join(", "),
  payment: o.payment?.method || o.payment?.type || "",
  paid: String(o.payment?.status || "").toLowerCase(),
  scheduledAt: o.scheduledAt || null,
  expiresAt: o.ackExpiresAt || null,
  createdAt: o.createdAt || new Date().toISOString(),
});

const clock = (ms) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

export default function SellerOrderAlerts() {
  const { user } = useAuth();
  const navigate = useNavigate();
  // the Orders page lists them itself (New Orders tab), so the popup must not cover that screen
  const onOrdersPage = /^\/seller\/orders/.test(useLocation().pathname);
  // orders only reach approved shops
  const approved = Boolean(user) && user.approved !== false && (!user.approvalStatus || user.approvalStatus === "approved");
  const [queue, setQueue] = useState([]);
  const [muted, setMuted] = useState(() => localStorage.getItem("seller_ring_muted") === "1");
  const [busy, setBusy] = useState("");
  const [rejecting, setRejecting] = useState("");
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const [error, setError] = useState("");
  const audioRef = useRef(null);
  const startedRef = useRef(0);
  const unlockedRef = useRef(false);
  const pollRef = useRef(null); // fetches the full order details (address, payment, timer) after a socket ping
  const doneRef = useRef(new Set()); // answered here: a late poll must not bring them back

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!queue.some((o) => o.expiresAt)) return undefined;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [queue]);
  // the server auto-cancels an order the shop never answered: take it off the popup when its time is up
  useEffect(() => {
    const over = queue.filter((o) => o.expiresAt && new Date(o.expiresAt).getTime() <= now).map((o) => o.orderId);
    if (over.length) {
      over.forEach((id) => doneRef.current.add(id));
      setQueue((q) => q.filter((o) => !over.includes(o.orderId)));
      window.dispatchEvent(new Event(SELLER_ORDERS_REFRESH_EVENT));
    }
  }, [now, queue]);

  const refreshOrdersPage = () => window.dispatchEvent(new Event(SELLER_ORDERS_REFRESH_EVENT));
  const drop = useCallback((id) => setQueue((q) => q.filter((o) => o.orderId !== id)), []);
  const add = useCallback((order) => {
    if (!order.orderId || doneRef.current.has(order.orderId)) return;
    setQueue((q) =>
      q.some((o) => o.orderId === order.orderId)
        ? q.map((o) => (o.orderId === order.orderId ? { ...o, ...Object.fromEntries(Object.entries(order).filter(([, v]) => v)) } : o))
        : [...q, order],
    );
  }, []);

  // browsers block sound until the first click/tap
  useEffect(() => {
    const unlock = () => {
      unlockedRef.current = true;
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  // answered on the Orders page: drop it here at once so the ring stops
  useEffect(() => {
    const onAnswered = (e) => {
      const id = String(e?.detail?.orderId || "");
      if (!id) return;
      doneRef.current.add(id);
      drop(id);
    };
    window.addEventListener("seller-order-answered", onAnswered);
    return () => window.removeEventListener("seller-order-answered", onAnswered);
  }, [drop]);

  // live: new orders and status changes
  useEffect(() => {
    const token = localStorage.getItem("auth_seller");
    if (!token || !approved) return undefined;
    const socket = getOrderSocket(token);
    if (!socket) return undefined;

    const onNew = (payload) => {
      if (isDone(payload?.status) && !/pending|placed/i.test(String(payload?.status))) return;
      add(fromSocket(payload));
      refreshOrdersPage();
      window.setTimeout(() => pollRef.current?.(), 800);
    };
    const onStatus = (payload) => {
      const id = keyOf(payload);
      // "confirmed" on the order only means the rider accepted (rider-first); the shop still has to answer.
      // Drop it when the shop's own step moved, or the order itself ended.
      const closed = /cancel|reject|deliver|picked|out_for/i.test(String(payload?.orderStatus || ""));
      if (id && ((payload?.sellerStatus && isDone(payload.sellerStatus)) || closed)) drop(id);
      // the Orders page refreshes itself (debounced) on status events
    };
    socket.on("new_order", onNew);
    socket.on("order:new", onNew);
    socket.on("order_status_update", onStatus);
    socket.on("order:status:update", onStatus);
    return () => {
      socket.off("new_order", onNew);
      socket.off("order:new", onNew);
      socket.off("order_status_update", onStatus);
      socket.off("order:status:update", onStatus);
    };
  }, [user?._id, approved, add, drop]); // eslint-disable-line react-hooks/exhaustive-deps

  // safety net: a missed socket event (or a reload) still rings for orders that are waiting
  useEffect(() => {
    if (!localStorage.getItem("auth_seller") || !approved) return undefined;
    let stop = false;
    const poll = async () => {
      try {
        const res = await sellerApi.getOrders({ page: 1, limit: 30 }, { forceRefresh: true });
        const p = res?.data?.result || res?.data?.data || {};
        const rows = Array.isArray(p.items) ? p.items : Array.isArray(p.orders) ? p.orders : [];
        if (stop) return;
        // the shop's own step, not the derived one: a rider-first order already reads "confirmed"
        const waiting = rows.filter((o) => {
          const own = String(o.sellerLegStatus || o.status || "").toLowerCase();
          const shown = String(o.status || "").toLowerCase();
          return own === "pending" && !/cancel|deliver|out_for|picked/.test(shown);
        });
        const waitingIds = new Set(waiting.map(keyOf));
        waiting.forEach((o) => add(fromList(o)));
        // anything the server no longer lists as pending was answered somewhere else
        setQueue((q) => q.filter((o) => waitingIds.has(o.orderId) || !rows.some((r) => keyOf(r) === o.orderId)));
      } catch {
        /* next poll retries */
      }
    };
    poll();
    pollRef.current = poll;
    const t = window.setInterval(poll, POLL_MS);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [user?._id, approved, add]); // eslint-disable-line react-hooks/exhaustive-deps

  // ring while anything is waiting
  useEffect(() => {
    if (!queue.length || muted) return undefined;
    if (!startedRef.current) startedRef.current = Date.now();
    const play = () => {
      if (!unlockedRef.current || Date.now() - startedRef.current > RING_MAX_MS) return;
      try {
        if (!audioRef.current) audioRef.current = new Audio(RING_SRC);
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => {});
      } catch {
        /* no sound available */
      }
    };
    play();
    const t = window.setInterval(play, RING_EVERY_MS);
    return () => {
      window.clearInterval(t);
      audioRef.current?.pause(); // a ring already playing stops with the last answered order
    };
  }, [queue.length > 0, muted]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!queue.length) startedRef.current = 0;
  }, [queue.length]);

  const toggleMute = () =>
    setMuted((m) => {
      localStorage.setItem("seller_ring_muted", m ? "0" : "1");
      return !m;
    });

  const answer = async (order, status, why) => {
    setBusy(order.orderId);
    setError("");
    try {
      await sellerApi.updateOrderStatus(order.orderId, status === "cancelled" ? { status, reason: why } : { status });
      doneRef.current.add(order.orderId);
      drop(order.orderId);
      setRejecting("");
      refreshOrdersPage();
    } catch (e) {
      setError(e?.response?.data?.message || e?.message || "Could not update the order");
    } finally {
      setBusy("");
    }
  };

  if (!queue.length || onOrdersPage || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-slate-900/50 p-3" role="presentation">
      <div className="w-full max-w-md max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 overflow-hidden" role="alertdialog" aria-label="New orders">
        <div className="flex items-center justify-between gap-2 bg-emerald-600 px-4 py-3 text-white">
          <div>
            <p className="text-sm font-black uppercase tracking-wide">
              {queue.length === 1 ? "New order" : `${queue.length} new orders`}
            </p>
            <p className="text-[11px] font-semibold text-emerald-100">Accept or reject to stop the ring</p>
          </div>
          <button type="button" onClick={toggleMute} className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-bold uppercase hover:bg-white/25">
            {muted ? "Sound off" : "Sound on"}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto bg-slate-50">
        <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto p-3">
          {queue.map((o) => (
            <div key={o.orderId} className={`snap-center shrink-0 self-start rounded-xl border border-slate-200 bg-white p-3 shadow-sm ${queue.length > 1 ? "w-[88%]" : "w-full"}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-black text-slate-900">#{o.orderId}</p>
                <p className="text-sm font-black text-emerald-700">{money(o.total)}</p>
              </div>
              {o.expiresAt ? (
                <p className={`mt-1 rounded-md px-2 py-1 text-center text-[11px] font-black uppercase ${new Date(o.expiresAt).getTime() - now < 60000 ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-700"}`}>
                  Respond within {clock(new Date(o.expiresAt).getTime() - now)} or it is cancelled
                </p>
              ) : null}
              {o.customer ? <p className="text-[11px] font-semibold text-slate-500">{o.customer}</p> : null}
              {o.address ? <p className="text-[11px] font-semibold text-slate-500">📍 {o.address}</p> : null}
              {o.payment ? (
                <p className="text-[11px] font-bold uppercase text-slate-600">
                  {/cod|cash/i.test(o.payment) ? "Cash on delivery" : "Paid online"}
                </p>
              ) : null}
              {o.scheduledAt ? (
                <p className="mt-1 rounded-md bg-green-50 px-2 py-1 text-center text-[11px] font-black uppercase text-green-700">
                  Scheduled for {new Date(o.scheduledAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: true })}
                </p>
              ) : null}
              <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                {o.items.map((it, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-emerald-50 font-black text-emerald-700">{it.quantity ?? it.qty}</span>
                    <span className="font-bold text-slate-800">
                      {it.name}
                      {it.price ? <span className="font-semibold text-slate-500"> · {money(it.price)}</span> : null}
                      {it.variantName ? <span className="font-semibold text-slate-500"> ({it.variantName})</span> : null}
                    </span>
                  </div>
                ))}
              </div>
              {o.note ? <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">Note: {o.note}</p> : null}
              {rejecting === o.orderId ? (
                <div className="mt-3 space-y-2">
                  <select value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold">
                    {REJECT_REASONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setRejecting("")} className="flex-1 rounded-lg border border-slate-200 py-2 text-xs font-bold text-slate-600">Back</button>
                    <button type="button" disabled={busy === o.orderId} onClick={() => answer(o, "cancelled", reason)} className="flex-1 rounded-lg bg-red-600 py-2 text-xs font-black uppercase text-white disabled:opacity-60">
                      {busy === o.orderId ? "..." : "Confirm reject"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => { setRejecting(o.orderId); setReason(REJECT_REASONS[0]); }} className="flex-1 rounded-lg bg-red-50 py-2 text-xs font-black uppercase text-red-600 hover:bg-red-100">Reject</button>
                  <button type="button" disabled={busy === o.orderId} onClick={() => answer(o, "confirmed")} className="flex-[2] rounded-lg bg-emerald-600 py-2 text-xs font-black uppercase text-white hover:bg-emerald-700 disabled:opacity-60">
                    {busy === o.orderId ? "..." : o.expiresAt ? `Accept order (${clock(new Date(o.expiresAt).getTime() - now)})` : "Accept order"}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
          {error ? <p className="mx-3 mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{error}</p> : null}
          {queue.length > 1 ? <p className="pb-2 text-center text-[10px] font-bold uppercase text-slate-400">Swipe sideways for the next order</p> : null}
        </div>
        <button type="button" onClick={() => navigate("/seller/orders")} className="border-t border-slate-200 bg-white py-2.5 text-xs font-black uppercase tracking-wide text-slate-600 hover:bg-slate-50">
          Open orders page
        </button>
      </div>
    </div>,
    document.body,
  );
}
