import test from 'node:test';
import assert from 'node:assert/strict';
import { userInZoneFilter } from '../src/utils/userZoneFilter.js';

test('food/quick zone polygon becomes a geoWithin filter on addresses and last location', () => {
  const f = userInZoneFilter({ coordinates: [{ latitude: 29, longitude: 78 }, { latitude: 29, longitude: 79 }, { latitude: 30, longitude: 78 }] });
  assert.equal(f.$or.length, 2);
  const ring = f.$or[0]['addresses.location'].$geoWithin.$geometry.coordinates[0];
  assert.deepEqual(ring[0], [78, 29]);
  assert.deepEqual(ring[0], ring[ring.length - 1]); // closed ring
});

test('taxi zone geometry is used as is', () => {
  const geometry = { type: 'Polygon', coordinates: [[[1, 1], [2, 1], [2, 2], [1, 1]]] };
  assert.equal(userInZoneFilter({ geometry }).$or[1].currentLocation.$geoWithin.$geometry, geometry);
});

test('a zone without an area matches nobody', () => {
  assert.deepEqual(userInZoneFilter({}), { _id: { $in: [] } });
  assert.deepEqual(userInZoneFilter({ coordinates: [{ latitude: 1, longitude: 1 }] }), { _id: { $in: [] } });
});
