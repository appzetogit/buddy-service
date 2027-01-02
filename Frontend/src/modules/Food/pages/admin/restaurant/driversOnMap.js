export const ago = (at, now = Date.now()) => {
  const time = at ? new Date(at).getTime() : 0
  if (!time) return "never"
  const min = Math.max(0, Math.round((now - time) / 60000))
  if (min < 1) return "just now"
  if (min < 60) return `${min} min ago`
  const hours = Math.round(min / 60)
  if (hours < 24) return `${hours} hr ago`
  const days = Math.round(hours / 24)
  return `${days} ${days === 1 ? "day" : "days"} ago`
}

/**
 * Who goes on the map: every online driver, at the newest position known (live feed or last saved).
 * `status` is the drivers-by-zone answer; until it arrives the live feed is shown as it is.
 */
export const driversOnMap = (status, liveBoys = []) => {
  const known = status && new Map(status.zones.flatMap((z) => z.drivers).map((d) => [d.id, d]))
  const out = new Map()
  for (const boy of liveBoys) {
    const d = known?.get(boy._id)
    if (known && !d?.online) continue
    const here = boy.availability.currentLocation
    out.set(boy._id, {
      id: boy._id, name: d?.name || boy.name, phone: d?.phone || boy.phone,
      lat: here.coordinates[1], lng: here.coordinates[0], heading: here.heading || 0, at: new Date(here.lastUpdate).getTime(),
    })
  }
  for (const d of known?.values() || []) {
    if (!d.online || !d.location) continue
    const at = d.location.at ? new Date(d.location.at).getTime() : 0
    if (!out.has(d.id) || out.get(d.id).at < at) {
      out.set(d.id, { id: d.id, name: d.name, phone: d.phone, lat: d.location.lat, lng: d.location.lng, heading: 0, at })
    }
  }
  return [...out.values()]
}
