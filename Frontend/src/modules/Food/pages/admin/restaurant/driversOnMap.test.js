import test from "node:test"
import assert from "node:assert/strict"
import { ago, driversOnMap } from "./driversOnMap.js"

const live = (_id, lat, lastUpdate) => ({ _id, name: "Live", phone: "1", availability: { currentLocation: { coordinates: [75, lat], lastUpdate } } })
const d = (id, online, location) => ({ id, name: id, phone: "2", online, location })

test("every online driver with a position is on the map, at the newest position", () => {
  const status = { zones: [{ drivers: [
    d("saved", true, { lat: 1, lng: 75, at: "2027-01-01T00:00:00Z" }),
    d("moved", true, { lat: 2, lng: 75, at: "2027-01-01T00:00:00Z" }),
    d("stale-feed", true, { lat: 3, lng: 75, at: "2027-01-01T00:00:00Z" }),
    d("off", false, { lat: 4, lng: 75, at: "2027-01-01T00:00:00Z" }),
    d("nowhere", true, null),
  ] }] }
  const feed = [live("moved", 20, Date.parse("2027-01-02")), live("stale-feed", 30, Date.parse("2026-12-01")), live("off", 40, Date.now()), live("unknown", 50, Date.now())]
  assert.deepEqual(driversOnMap(status, feed).map((x) => [x.id, x.lat]), [["moved", 20], ["stale-feed", 3], ["saved", 1]])
  assert.deepEqual(driversOnMap(null, feed).length, 4)
})

test("ago", () => {
  const now = Date.parse("2027-01-02T12:00:00Z")
  assert.equal(ago(null), "never")
  assert.equal(ago("2027-01-02T11:59:50Z", now), "just now")
  assert.equal(ago("2027-01-02T09:00:00Z", now), "3 hr ago")
  assert.equal(ago("2027-01-01T12:00:00Z", now), "1 day ago")
})
