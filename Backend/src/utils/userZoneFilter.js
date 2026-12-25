import mongoose from 'mongoose';
import { coordinatesToGeoJSONPolygon } from './zoneOverlap.js';

/**
 * Customers living in a zone: any saved address, or the last known GPS point, inside the zone polygon.
 * `zone` is a Food/Quick zone doc ({ coordinates: [{latitude, longitude}] }) or a Taxi zone ({ geometry }).
 * Returns a Mongo filter; a zone with no usable area matches nobody (never "everybody").
 */
export function userInZoneFilter(zone) {
  const polygon = zone?.geometry?.type === 'Polygon' ? zone.geometry : coordinatesToGeoJSONPolygon(zone?.coordinates || []);
  if (!polygon) return { _id: { $in: [] } };
  return {
    $or: [
      { 'addresses.location': { $geoWithin: { $geometry: polygon } } },
      { currentLocation: { $geoWithin: { $geometry: polygon } } },
    ],
  };
}

/** Loads the zone and returns the user filter, or null when no zone was asked for. */
export async function userZoneFilterFromQuery(zoneIdRaw, Model, select = 'coordinates geometry') {
  const id = String(zoneIdRaw || '').trim();
  if (!id || id === 'all') return null;
  if (!mongoose.isValidObjectId(id)) return { _id: { $in: [] } };
  const zone = await Model.findById(id).select(select).lean();
  return zone ? userInZoneFilter(zone) : { _id: { $in: [] } };
}
