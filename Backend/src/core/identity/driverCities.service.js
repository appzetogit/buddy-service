import { FoodZone } from '../../modules/food/admin/models/zone.model.js';
import { QuickZone } from '../../modules/quick-commerce/models/quick_zone.model.js';
import { Zone as TaxiZone } from '../../modules/taxi/driver/models/Zone.js';
import { isPointInPolygon } from '../../utils/geo.js';
import { runWithScope, idsFor } from '../admin/zoneScope.js';
import { ValidationError } from '../auth/errors.js';

/**
 * Food, Marketplace and Taxi each have their own zones. A driver picks one city; this works out which
 * zone of each service that city is in (same name, else the zone the city's centre lies in).
 */
const key = (text) => String(text || '').trim().toLowerCase();
const words = (text) => ` ${key(text).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;
const title = (text) => String(text || '').trim().replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase());

const FIELDS = { food: 'food', quick: 'quickCommerce', taxi: 'taxi' };

const centerOf = (area) => ({
  lat: area.reduce((sum, p) => sum + p.latitude, 0) / area.length,
  lng: area.reduce((sum, p) => sum + p.longitude, 0) / area.length,
});

/** zones = { food, quick, taxi }: each a list of { id, name, area: [{ latitude, longitude }] }. */
export const buildCities = (zones) => {
  const cities = new Map();
  for (const field of Object.keys(FIELDS)) {
    for (const zone of zones[field]) {
      const id = key(zone.name);
      if (!id) continue;
      const city = cities.get(id) || { id, name: title(zone.name), zones: {}, area: zone.area };
      city.zones[field] ??= zone.id;
      cities.set(id, city);
    }
  }
  return [...cities.values()].map(({ area, ...city }) => {
    // A taxi zone can be a whole state: its centre says nothing about Food or Marketplace.
    if (area.length && (city.zones.food || city.zones.quick)) {
      const { lat, lng } = centerOf(area);
      for (const field of Object.keys(FIELDS)) {
        city.zones[field] ??= zones[field].find((z) => isPointInPolygon(lat, lng, z.area))?.id;
      }
    }
    const services = Object.keys(FIELDS).filter((f) => city.zones[f]).map((f) => FIELDS[f]);
    const taxiOnly = services.length === 1 && services[0] === 'taxi';
    return { ...city, services, taxiOnly, label: taxiOnly ? `${city.name} (Taxi only)` : city.name };
  }).sort((a, b) => a.taxiOnly - b.taxiOnly || a.name.localeCompare(b.name));
};

/** Every zone of the three services: { food, quick, taxi } lists of { id, name, active, area }. */
export const loadZones = () => runWithScope(null, async () => {
  const [food, quick, taxi] = await Promise.all([
    FoodZone.find().select('name zoneName isActive coordinates').lean(),
    QuickZone.find().select('name zoneName isActive coordinates').lean(),
    TaxiZone.find().select('name active status geometry').lean(),
  ]);
  const plain = (z) => ({ id: String(z._id), name: z.name || z.zoneName, active: z.isActive !== false, area: z.coordinates || [] });
  return {
    food: food.map(plain),
    quick: quick.map(plain),
    taxi: taxi.map((z) => ({
      id: String(z._id),
      name: z.name,
      active: z.active !== false && z.status !== 'inactive',
      area: (z.geometry?.coordinates?.[0] || []).map(([longitude, latitude]) => ({ latitude, longitude })),
    })),
  };
});

export const listDriverCities = async () => {
  const zones = await loadZones();
  return buildCities(Object.fromEntries(Object.entries(zones).map(([f, list]) => [f, list.filter((z) => z.active)])));
};

/** What the driver app and the admin panel show (no zone ids). */
export const publicCity = ({ id, name, label, services }) => ({ id, name, label, services });

/** The cities an employee may give a driver: those in their own zones. Everyone for the main admin. */
export const listAdminCities = async () => {
  const food = idsFor('food');
  const quick = idsFor('quick');
  const cities = await listDriverCities();
  if (!food && !quick) return cities;
  const has = (ids, id) => Boolean(id && ids?.some((x) => String(x) === id));
  return cities.filter((c) => has(food, c.zones.food) || has(quick, c.zones.quick));
};

/** The city named somewhere in free text ("Kashipur, Uttarakhand"); proper cities win over a taxi-only state. */
export const matchCity = (cities, text) => cities.find((c) => words(text).includes(words(c.name)));

export const toWorkZone = (city) => ({
  cityId: city.id,
  food: city.zones.food || null,
  quick: city.zones.quick || null,
  taxi: city.zones.taxi || null,
});

const SERVICE_NAMES = { food: 'Food', quickCommerce: 'Marketplace', taxi: 'Taxi' };

/** The driver's chosen city, or an error that says where we do work. */
export const requireCity = (cities, { cityId, text, services = [] }) => {
  const city = cityId !== undefined ? cities.find((c) => c.id === key(cityId)) : matchCity(cities, text);
  if (!city) {
    throw new ValidationError(`Service is not available in your city yet. We work in: ${cities.map((c) => c.label).join(', ')}`);
  }
  if (services.length && !services.some((s) => city.services.includes(s))) {
    throw new ValidationError(`${services.map((s) => SERVICE_NAMES[s] || s).join(', ')} is not available in ${city.name} yet`);
  }
  return city;
};

/** The zone fields of a partner profile for the identity's chosen city ({} when none was chosen). */
export const partnerZoneFields = (identity) => {
  const z = identity?.workZone;
  return z?.cityId ? { zone: z.food || null, quickZoneId: z.quick || null, taxiZoneId: z.taxi || null } : {};
};

/** Map of zone id -> name over all three services. */
export const loadZoneNames = async () => {
  const zones = await loadZones();
  return new Map(Object.values(zones).flat().map((z) => [z.id, title(z.name)]));
};

/** { zone: 'Kashipur', zones: { food, quickCommerce, taxi } } by name; '' when not set. */
export const describeZones = (names, partner, identity) => {
  const src = partner || partnerZoneFields(identity);
  const name = (id) => names.get(String(id || '')) || '';
  const zones = { food: name(src.zone), quickCommerce: name(src.quickZoneId), taxi: name(src.taxiZoneId) };
  return { zone: zones.food || zones.quickCommerce || zones.taxi, zones };
};
