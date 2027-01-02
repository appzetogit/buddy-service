import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { groupDriversByZone } from '../src/modules/food/admin/services/driverZoneStatus.service.js';

after(() => setTimeout(() => process.exit(), 200).unref());

test('drivers are counted under their zone, online and offline apart', () => {
  const now = Date.parse('2027-01-02T10:00:00Z');
  const names = new Map([['f1', 'Indore'], ['f2', 'Khandwa'], ['t9', 'Uttarakhand']]);
  const p = (_id, zone, availabilityStatus, seen, extra) => ({ _id, name: _id, zone, availabilityStatus, presence: { lastSeenAt: seen }, ...extra });
  const out = groupDriversByZone([{ _id: 'f1' }, { _id: 'f2' }], [
    p('off', 'f1', 'offline', new Date(now)),
    p('killed', 'f1', 'online', new Date(now - 86400000)),
    p('live', 'f1', 'online', undefined, { lastLocationAt: new Date(now - 60000).toISOString(), lastLat: 22.7, lastLng: 75.8 }),
    p('taxi', null, undefined, undefined, { taxiZoneId: 't9' }),
    p('nowhere', null, 'online', undefined),
  ], names, now);

  assert.deepEqual(out.zones.map((z) => [z.name, z.total, z.online, z.offline, z.activeNow]), [
    ['Indore', 3, 2, 1, 1],
    ['Khandwa', 0, 0, 0, 0],
    ['Uttarakhand', 1, 0, 1, 0],
    ['Zone not set', 1, 1, 0, 0],
  ]);
  assert.deepEqual(out.zones[0].drivers.map((d) => d.name), ['live', 'killed', 'off']);
  assert.deepEqual([out.total, out.online, out.offline, out.activeNow], [5, 3, 2, 1]);
  assert.equal(out.zones[3].drivers[0].lastSeenAt, null);
  assert.equal(out.zones[3].drivers[0].location, null);
  assert.equal(out.zones[0].drivers[0].location.lat, 22.7);
});
