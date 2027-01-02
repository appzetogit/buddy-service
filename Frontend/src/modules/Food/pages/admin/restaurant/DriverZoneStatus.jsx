import { useEffect, useState } from "react"
import { adminAPI } from "@food/api"
import { ago } from "./driversOnMap"

const REFRESH_MS = 30000

const Counts = ({ of }) => (
  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
    <span className="font-semibold text-green-700">{of.online} online</span>
    <span className="font-semibold text-slate-600">{of.offline} offline</span>
  </div>
)

/** Zone-wise driver counts above the map (children), and the drivers of the picked zone beside it. */
export default function DriverZoneStatus({ onZoneSelect, onDriverSelect, onData, children }) {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [zoneId, setZoneId] = useState("all")
  const [status, setStatus] = useState("all")

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const res = await adminAPI.getDriverZoneStatus()
        if (!alive) return
        setData(res.data.data)
        onData?.(res.data.data)
        setFailed(false)
      } catch {
        if (alive) setFailed(true)
      }
    }
    load()
    const timer = setInterval(() => { if (!document.hidden) load() }, REFRESH_MS)
    return () => { alive = false; clearInterval(timer) }
    // onData is a state setter: it never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const zones = data?.zones || []
  const cards = data ? [{ ...data, id: "all", name: "All zones" }, ...zones] : []
  const picked = cards.find((z) => z.id === zoneId) || cards[0]
  const inZone = zones
    .filter((z) => !picked || picked.id === "all" || z.id === picked.id)
    .flatMap((z) => z.drivers.map((d) => ({ ...d, zone: z.name })))
  const drivers = inZone
    .filter((d) => status === "all" || d.online === (status === "online"))
    .sort((a, b) => b.online - a.online || b.seenRecently - a.seenRecently)

  const pick = (id) => {
    setZoneId(id)
    onZoneSelect?.(id)
  }

  return (
    <>
      {failed && (
        <p role="alert" className="mb-4 rounded-lg border border-slate-200 bg-white p-4 text-sm text-red-700">
          Driver counts could not be loaded{data ? "; showing the last ones" : ""}. Trying again every 30 seconds.
        </p>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {cards.map((z) => (
          <button
            key={z.id}
            type="button"
            aria-pressed={picked.id === z.id}
            onClick={() => pick(z.id)}
            className={`rounded-lg border bg-white p-4 text-left shadow-sm transition-colors ${picked.id === z.id ? "border-green-600 ring-1 ring-green-600" : "border-slate-200 hover:border-slate-400"}`}
          >
            <div className="truncate text-sm font-semibold text-slate-700" title={z.name}>{z.name}</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {z.total} <span className="text-sm font-medium text-slate-600">{z.total === 1 ? "driver" : "drivers"}</span>
            </div>
            <Counts of={z} />
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="order-last min-w-0 xl:order-none xl:col-span-2">{children}</div>

        <div className="flex max-h-[760px] flex-col rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold text-slate-900">Drivers: {picked?.name || "All zones"}</h2>
          {picked && (
            <p className="mt-1 text-xs text-slate-600">
              {picked.activeNow} of {picked.online} online drivers had the app running in the last 10 minutes.
            </p>
          )}
          <div className="my-3 flex flex-wrap gap-2">
            {[["all", "All", picked?.total], ["online", "Online", picked?.online], ["offline", "Offline", picked?.offline]].map(([id, label, n]) => (
              <button
                key={id}
                type="button"
                aria-pressed={status === id}
                onClick={() => setStatus(id)}
                className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${status === id ? "border-green-700 bg-green-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
              >
                {label} ({n ?? 0})
              </button>
            ))}
          </div>

          <ul className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto">
            {drivers.map((d) => (
              <li key={d.id} className="flex items-start justify-between gap-3 py-3 pr-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-900">{d.name || "No name"}</div>
                  <div className="text-xs text-slate-600">{d.phone} · {d.zone}</div>
                  {d.online && (d.location ? (
                    <button type="button" onClick={() => onDriverSelect?.(d.id)} className="mt-1 text-xs font-semibold text-green-700 underline">
                      Show on map
                    </button>
                  ) : <div className="mt-1 text-xs text-slate-600">No location received yet</div>)}
                </div>
                <div className="shrink-0 text-right">
                  <div className={`flex items-center justify-end gap-1.5 text-sm font-semibold ${d.online ? "text-green-700" : "text-slate-600"}`}>
                    <span className={`h-2 w-2 rounded-full ${d.online ? "bg-green-600" : "bg-slate-400"}`} />
                    {d.online ? "Online" : "Offline"}
                  </div>
                  <div className={`text-xs ${d.online && !d.seenRecently ? "font-semibold text-red-700" : "text-slate-600"}`}>{d.lastSeenAt ? `Seen ${ago(d.lastSeenAt)}` : "Never seen"}</div>
                </div>
              </li>
            ))}
            {drivers.length === 0 && (
              <li className="py-6 text-center text-sm text-slate-600">
                {data ? "No drivers here." : failed ? "No data yet." : "Loading drivers..."}
              </li>
            )}
          </ul>
        </div>
      </div>
    </>
  )
}
