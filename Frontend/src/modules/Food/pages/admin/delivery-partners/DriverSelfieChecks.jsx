import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, Clock, Search, RefreshCw, X, User } from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/services/api/axios";

const SERVICE_BADGE = {
  food: { label: "Food", cls: "bg-orange-100 text-orange-700 border-orange-200" },
  quickCommerce: { label: "Marketplace (QC)", cls: "bg-emerald-100 text-emerald-700 border-emerald-200" },
  taxi: { label: "Taxi", cls: "bg-sky-100 text-sky-700 border-sky-200" },
};

const formatRemaining = (seconds) => {
  const s = Math.max(0, Number(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
};

function DriverDetails({ item }) {
  const d = item.driver;
  if (!d) return <p className="text-xs text-rose-600">Driver account not found (may be deleted).</p>;
  const rows = [
    ["Driver ID", `DP-${String(item.driverId).slice(-8).toUpperCase()}`],
    ["Account", d.status],
    ["Now", d.availabilityStatus],
    ["City", [d.city, d.state].filter(Boolean).join(", ")],
    ["Email", d.email],
    ["Vehicle", [d.vehicleName, d.vehicleNumber].filter(Boolean).join(" • ")],
    ["Taxi vehicle", [d.taxiVehicleName, d.taxiVehicleNumber].filter(Boolean).join(" • ")],
    ["Rating", d.totalRatings ? `${d.rating} (${d.totalRatings})` : ""],
    ["Joined", d.createdAt ? new Date(d.createdAt).toLocaleDateString("en-GB") : ""],
  ];
  return (
    <dl className="text-xs space-y-0.5 pt-1">
      {rows.filter(([, value]) => value).map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3">
          <dt className="text-slate-400 shrink-0">{label}</dt>
          <dd className="text-slate-700 text-right break-all">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function DriverSelfieChecks() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [service, setService] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [previewItem, setPreviewItem] = useState(null);

  const fetchSelfies = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get("/food/admin/delivery/selfie-checks", {
        params: {
          page,
          limit: 24,
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(service ? { service } : {}),
        },
      });
      const payload = res?.data?.data || {};
      setItems(Array.isArray(payload.items) ? payload.items : []);
      setPagination(payload.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load driver selfie checks");
    } finally {
      setLoading(false);
    }
  }, [page, search, service]);

  const openProfile = (item) => {
    const params = new URLSearchParams({ view: item.driverId, phone: item.driver?.phone || item.driverPhone || "" });
    navigate(`/admin/food/delivery-partners?${params}`);
  };

  useEffect(() => {
    const t = setTimeout(fetchSelfies, 250);
    return () => clearTimeout(t);
  }, [fetchSelfies]);

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Camera className="w-5 h-5 text-emerald-600" />
            Driver Live Selfies (Every 3 Orders • 24h Retention)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Unified camera selfies uploaded by Food, Quick Commerce, and Taxi drivers. Photos automatically delete after 24 hours.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchSelfies}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search by driver name or phone..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {[
            { value: "", label: "All Services" },
            { value: "food", label: "Food" },
            { value: "quickCommerce", label: "Marketplace (QC)" },
            { value: "taxi", label: "Taxi" },
          ].map((tab) => (
            <button
              key={tab.value || "all"}
              type="button"
              onClick={() => {
                setPage(1);
                setService(tab.value);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                service === tab.value
                  ? "bg-emerald-600 text-white border-emerald-600"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Loading driver selfies...
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          No active driver selfie checks in the last 24 hours.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {items.map((item) => {
            const badge = SERVICE_BADGE[item.service] || SERVICE_BADGE.food;
            return (
              <div
                key={item._id}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition"
              >
                <button
                  type="button"
                  onClick={() => setPreviewItem(item)}
                  className="w-full h-52 bg-slate-100 block overflow-hidden relative group"
                >
                  <img
                    src={item.imageUrl}
                    alt={item.driverName || "Driver Selfie"}
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                  />
                  <span
                    className={`absolute top-2.5 left-2.5 px-2 py-0.5 text-[10px] font-bold rounded-full border ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                  <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 text-[10px] font-semibold rounded-full bg-slate-900/80 text-white flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatRemaining(item.expiresInSeconds)}
                  </span>
                </button>
                <div className="p-3 space-y-1">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {item.driverName || "Driver"}
                  </p>
                  <p className="text-xs text-slate-500">{item.driverPhone || "No phone"}</p>
                  <p className="text-[11px] text-slate-400">
                    Uploaded: {item.createdAt ? new Date(item.createdAt).toLocaleString() : "-"}
                  </p>
                  <DriverDetails item={item} />
                  {item.driver && (
                    <button
                      type="button"
                      onClick={() => openProfile(item)}
                      className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                    >
                      <User className="w-3.5 h-3.5" />
                      View Profile
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pagination.pages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-slate-500">
            Showing page {pagination.page} of {pagination.pages} ({pagination.total} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border text-xs font-semibold disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={page >= pagination.pages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 rounded-lg border text-xs font-semibold disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{previewItem.driverName}</h3>
                <p className="text-xs text-slate-500">{previewItem.driverPhone}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewItem.imageUrl}
              alt={previewItem.driverName}
              className="w-full max-h-[70vh] object-contain bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
}
