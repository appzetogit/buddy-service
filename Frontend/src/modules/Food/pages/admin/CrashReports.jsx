import { useCallback, useEffect, useState } from "react"
import { Bug, Car, RefreshCw, Store, ShoppingBag, User, Clock } from "lucide-react"
import { adminAPI } from "@food/api"
import StatCard from "@/shared/components/admin/StatCard"

const APPS = [
  { key: "user", label: "User app", icon: User, accent: "bg-blue-200" },
  { key: "driver", label: "Driver app", icon: Car, accent: "bg-amber-200" },
  { key: "restaurant", label: "Restaurant app", icon: Store, accent: "bg-purple-200" },
  { key: "seller", label: "Seller app", icon: ShoppingBag, accent: "bg-teal-200" },
]
const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-")
const control = "rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm"

export default function CrashReports() {
  const [filters, setFilters] = useState({ app: "", fatal: "", search: "", fingerprint: "", page: 1 })
  const [data, setData] = useState(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await adminAPI.getCrashReports(filters)
      setData(res.data?.data || null)
      setError("")
    } catch (e) {
      setError(e?.response?.data?.message || "Could not load crash reports")
    } finally {
      setLoading(false)
    }
  }, [filters])

  useEffect(() => {
    const t = setTimeout(load, 300) // waits for typing to pause
    return () => clearTimeout(t)
  }, [load])

  const set = (patch) => setFilters((f) => ({ ...f, page: 1, ...patch }))
  const open = async (id) => {
    try {
      const res = await adminAPI.getCrashReport(id)
      setDetail(res.data?.data || null)
    } catch (e) {
      setError(e?.response?.data?.message || "Could not load this report")
    }
  }

  return (
    <div className="space-y-4 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-neutral-900">Crash Reports</h1>
          <p className="text-sm text-neutral-500">Crashes from all four apps. Reports are deleted automatically after 30 days.</p>
        </div>
        <button type="button" onClick={load} className={`${control} flex items-center gap-2 font-semibold`}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard title="Last 24 hours" value={data?.last24h ?? "-"} icon={<Clock className="h-5 w-5" />} accent="bg-red-200" />
        {APPS.map((a) => (
          <StatCard
            key={a.key}
            title={a.label}
            value={data?.counts?.[a.key] ?? "-"}
            helper="Last 30 days"
            icon={<a.icon className="h-5 w-5" />}
            accent={a.accent}
            onClick={() => set({ app: a.key, fingerprint: "" })}
          />
        ))}
      </div>

      <div className="flex flex-wrap gap-3 rounded-xl border border-neutral-200 bg-white p-3">
        <input
          className={`${control} min-w-[220px] flex-1`}
          placeholder="Search name, phone, user id, IP, error, screen"
          value={filters.search}
          onChange={(e) => set({ search: e.target.value })}
        />
        <select className={control} value={filters.app} onChange={(e) => set({ app: e.target.value })}>
          <option value="">All apps</option>
          {APPS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
        </select>
        <select className={control} value={filters.fatal} onChange={(e) => set({ fatal: e.target.value })}>
          <option value="">All errors</option>
          <option value="true">Crashes only (fatal)</option>
        </select>
        {filters.fingerprint && (
          <button type="button" className={control} onClick={() => set({ fingerprint: "" })}>Show all issues ✕</button>
        )}
      </div>

      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      {!filters.fingerprint && data?.top?.length > 0 && (
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-neutral-900">Most frequent issues</h2>
          {data.top.map((t) => (
            <button key={t._id} type="button" onClick={() => set({ fingerprint: t._id })} className="flex w-full items-center justify-between gap-3 border-t border-neutral-100 py-2 text-left text-sm hover:bg-neutral-50">
              <span className="min-w-0 flex-1 truncate"><b>{t.app}</b> · {t.errorType}: {t.message}</span>
              <span className="shrink-0 text-neutral-500">{t.count} times · {t.users} users · {when(t.lastSeen)}</span>
            </button>
          ))}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead>
            <tr>{["Time", "App", "User", "IP", "Screen", "Error", "Device"].map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr>
          </thead>
          <tbody>
            {data?.items?.map((r) => (
              <tr key={r._id} onClick={() => open(r._id)} className="cursor-pointer border-t border-neutral-100">
                <td className="whitespace-nowrap px-4 py-3">{when(r.occurredAt)}</td>
                <td className="px-4 py-3">{r.app}{r.fatal && <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">Crash</span>}</td>
                <td className="px-4 py-3">{r.userName || r.userId || "Not logged in"}<div className="text-xs text-neutral-500">{r.userPhone}{r.userId && !r.verified ? " (unverified)" : ""}</div></td>
                <td className="px-4 py-3">{r.ip}</td>
                <td className="px-4 py-3">{r.screen || "-"}</td>
                <td className="max-w-xs px-4 py-3"><button type="button" className="block w-full truncate text-left"><b>{r.errorType}</b> {r.message}</button></td>
                <td className="px-4 py-3">{r.deviceModel || "-"}<div className="text-xs text-neutral-500">{r.platform} {r.osVersion} · v{r.appVersion}</div></td>
              </tr>
            ))}
            {!loading && !data?.items?.length && (
              <tr><td colSpan={7} className="px-4 py-10 text-center text-neutral-500"><Bug className="mx-auto mb-2 h-6 w-6" />No crash reports</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {data?.pages > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          <button type="button" className={control} disabled={filters.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>Previous</button>
          <span>Page {data.page} of {data.pages} · {data.total} reports</span>
          <button type="button" className={control} disabled={filters.page >= data.pages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>Next</button>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => setDetail(null)} onKeyDown={(e) => e.key === "Escape" && setDetail(null)}>
          <div role="dialog" aria-modal="true" aria-label="Crash detail" className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-neutral-900">{detail.errorType}</h2>
                <p className="break-words text-sm text-neutral-600">{detail.message}</p>
              </div>
              <button type="button" autoFocus onClick={() => setDetail(null)} className={control}>Close</button>
            </div>
            <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {[
                ["App", `${detail.app} ${detail.appVersion} (${detail.buildNumber})`],
                ["Time", when(detail.occurredAt)],
                ["User", `${detail.userName || "Not logged in"} ${detail.userPhone || ""}${detail.userId && !detail.verified ? " (unverified)" : ""}`],
                ["User ID", detail.userId || "-"],
                ["IP address", detail.ip],
                ["Screen", detail.screen || "-"],
                ["What the user was doing", detail.action || "-"],
                ["Device", `${detail.deviceModel} · ${detail.platform} ${detail.osVersion} · ${detail.network}`],
              ].map(([k, v]) => (
                <div key={k} className="min-w-0"><dt className="text-xs text-neutral-500">{k}</dt><dd className="break-words">{v}</dd></div>
              ))}
            </dl>
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-neutral-100 p-3 text-xs">{detail.stack || "No stack trace"}</pre>
          </div>
        </div>
      )}
    </div>
  )
}
