import assert from 'node:assert/strict';
import { SetPrice } from '../admin/models/SetPrice.js';
import { resolveSetPriceForRide } from './rideService.js';
import { resolveDeliveryTariff } from './deliveryTariffService.js';

const id = (n) => String(n).padStart(24, '0');
const [INDORE, UK, LOC_I, LOC_U, BIKE, AUTO] = [1, 2, 3, 4, 5, 6].map(id);
const row = (name, zone, loc, price, vehicle = BIKE, type = 'both') => ({
  _id: name, vehicle_type: vehicle, zone_id: zone, service_location_id: loc,
  transport_type: type, active: 1, status: 'active', pricing_scope: 'ride', base_price: price,
});
// Newest first, as the queries sort: the Indore row is the most recently edited one.
let rows = [row('indore', INDORE, LOC_I, 40), row('all', null, null, 50), row('autoIndore', INDORE, LOC_I, 70, AUTO)];
const matches = (r, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$or') return v.some((s) => matches(r, s));
  if (v && typeof v === 'object' && '$in' in v) return v.$in.includes(r[k]);
  return (r[k] ?? null) === v;
});
const query = (result) => ({ sort() { return this; }, select() { return this; }, lean: async () => result });
SetPrice.findOne = (f) => query(rows.find((r) => matches(r, f)) || null);
SetPrice.find = (f) => query(rows.filter((r) => matches(r, f)));

const ride = async (zoneId, serviceLocationId, vehicleTypeId = BIKE) =>
  (await resolveSetPriceForRide({ zoneId, serviceLocationId, vehicleTypeId }))?._id;
assert.equal(await ride(INDORE, LOC_I), 'indore');
assert.equal(await ride(UK, LOC_U), 'all'); // not Indore's newer row
assert.equal(await ride(null, null), 'all');
assert.equal(await ride(UK, LOC_U, AUTO), 'autoIndore'); // no "All Zones" row: behaves as before

const parcel = async (zone) => resolveDeliveryTariff({ vehicle: { _id: BIKE }, zone });
assert.equal((await parcel({ _id: INDORE, service_location_id: LOC_I })).setPriceId, 'indore');
const uk = await parcel({ _id: UK, service_location_id: LOC_U });
assert.deepEqual([uk.setPriceId, uk.source, uk.basePrice], ['all', 'all_zones', 50]);
assert.equal((await parcel(null)).setPriceId, 'all');
rows = [];
assert.equal((await parcel(null)).source, 'vehicle');
console.log('allZonesPrice ok');
process.exit(0);
