// Photos the rider took on the job: the bill / parcel at pickup and the parcel at the drop.
// Shared by the Food and Quick Commerce admin order views. `photos` = { pickup: [...], drop: [...] } from the API.
const fmt = (value) => {
  if (!value) return ""
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
}

function PhotoGroup({ title, items }) {
  return (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</p>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-500">
          No photo uploaded by the rider.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.map((photo, i) => (
            <a
              key={`${photo.imageUrl}-${i}`}
              href={photo.imageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group block overflow-hidden rounded-xl border border-slate-200 bg-white"
            >
              <img src={photo.imageUrl} alt={photo.label || title} loading="lazy" className="h-32 w-full object-cover transition group-hover:opacity-90" />
              <div className="px-2 py-1.5">
                {photo.label ? <p className="truncate text-[11px] font-semibold text-slate-700">{photo.label}</p> : null}
                {photo.at ? <p className="text-[10px] text-slate-500">{fmt(photo.at)}</p> : null}
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

export default function DeliveryPhotos({ photos }) {
  const pickup = Array.isArray(photos?.pickup) ? photos.pickup : []
  const drop = Array.isArray(photos?.drop) ? photos.drop : []
  return (
    <div className="space-y-4">
      <PhotoGroup title="Pickup photo" items={pickup} />
      <PhotoGroup title="Drop (delivery) photo" items={drop} />
    </div>
  )
}
