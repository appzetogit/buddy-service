import { FoodZone } from '../models/zone.model.js';
import { FoodDeliveryPartner } from '../../delivery/models/deliveryPartner.model.js';
import { describeZones, loadZoneNames } from '../../../../core/identity/driverCities.service.js';

/** "Online" is the driver's own switch and stays on when the app is killed; this tells the two apart. */
const SEEN_RECENTLY_MS = 10 * 60 * 1000;

const count = (drivers) => {
  const online = drivers.filter((d) => d.online).length;
  return {
    total: drivers.length,
    online,
    offline: drivers.length - online,
    activeNow: drivers.filter((d) => d.online && d.seenRecently).length,
  };
};

/** Every Food zone (also the empty ones), then drivers of other zones, then drivers without a zone. */
export const groupDriversByZone = (zones, partners, zoneNames, now = Date.now()) => {
  const groups = new Map(zones.map((z) => [String(z._id), {
    id: String(z._id), name: zoneNames.get(String(z._id)) || z.name || z.zoneName || 'Unnamed zone', drivers: [],
  }]));
  const noZone = { id: 'none', name: 'Zone not set', drivers: [] };

  for (const p of partners) {
    const name = describeZones(zoneNames, p).zone;
    let group = groups.get(String(p.zone || ''));
    if (!group && name) {
      const id = `other:${name.toLowerCase()}`;
      group = groups.get(id) || { id, name, drivers: [] };
      groups.set(id, group);
    }
    const seen = Math.max(0, ...[p.presence?.lastSeenAt, p.lastLocationAt].map((t) => (t && new Date(t).getTime()) || 0));
    (group || noZone).drivers.push({
      id: String(p._id),
      name: p.name || '',
      phone: p.phone || '',
      online: p.availabilityStatus === 'online',
      seenRecently: seen > 0 && now - seen <= SEEN_RECENTLY_MS,
      lastSeenAt: seen ? new Date(seen).toISOString() : null,
      location: p.lastLat && p.lastLng ? { lat: p.lastLat, lng: p.lastLng, at: p.lastLocationAt || null } : null,
    });
  }

  const list = [...groups.values(), ...(noZone.drivers.length ? [noZone] : [])].map((g) => ({
    ...g,
    drivers: g.drivers.sort((a, b) => b.online - a.online || b.seenRecently - a.seenRecently || a.name.localeCompare(b.name)),
    ...count(g.drivers),
  }));
  return { ...count(list.flatMap((g) => g.drivers)), zones: list };
};

export const getDriverZoneStatus = async () => {
  const [zones, partners, zoneNames] = await Promise.all([
    FoodZone.find().select('name zoneName').sort({ name: 1 }).lean(),
    FoodDeliveryPartner.find({ status: 'approved' })
      .select('name phone zone quickZoneId taxiZoneId availabilityStatus presence lastLocationAt lastLat lastLng').lean(),
    loadZoneNames(),
  ]);
  return groupDriversByZone(zones, partners, zoneNames);
};
