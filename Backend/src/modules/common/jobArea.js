/**
 * Which riders an admin may hand a job to: only those in the zone the order / ride was made in.
 *
 * Same rule as auto dispatch (the rider's last location must be inside the pickup's zone). A rider
 * with no location on record counts by the zone saved on their profile.
 */
import mongoose from 'mongoose';
import { ValidationError } from '../../core/auth/errors.js';
import { isPointInPolygon } from '../../utils/geo.js';
import { haversineKm } from '../../core/location/haversine.util.js';
import { FoodDeliveryPartner } from '../food/delivery/models/deliveryPartner.model.js';
import { FoodOrder } from '../food/orders/models/order.model.js';
import { FoodZone } from '../food/admin/models/zone.model.js';
import { QuickOrder } from '../quick-commerce/models/quickOrder.model.js';
import { Seller } from '../quick-commerce/seller/models/seller.model.js';
import { Ride } from '../taxi/user/models/Ride.js';

/** Used only when the pickup lies in no drawn zone at all. */
const NO_ZONE_RADIUS_KM = 25;

export const RIDER_AREA_FIELDS = 'zone zoneId currentLocation location lastLat lastLng';

const toPoint = (coordinates) => {
    const [lng, lat] = Array.isArray(coordinates) ? coordinates.map(Number) : [];
    return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : null;
};

export const riderPoint = (rider) =>
    toPoint(rider?.currentLocation?.coordinates)
    || toPoint([rider?.lastLng ?? NaN, rider?.lastLat ?? NaN])
    || toPoint(rider?.location?.coordinates);

/** `area`: { zoneIds, polygons: [[{latitude, longitude}]], pickup } */
export const isRiderInArea = (rider, area) => {
    const point = riderPoint(rider);
    if (point) {
        if (area.polygons.length) return area.polygons.some((polygon) => isPointInPolygon(point.lat, point.lng, polygon));
        return Boolean(area.pickup) && haversineKm(area.pickup.lat, area.pickup.lng, point.lat, point.lng) <= NO_ZONE_RADIUS_KM;
    }
    return [rider?.zone, rider?.zoneId].some((zone) => zone && area.zoneIds.includes(String(zone?._id || zone)));
};

const byIdOr = (id, field) => (mongoose.Types.ObjectId.isValid(String(id)) ? { _id: id } : { [field]: String(id) });

const fromZone = (zone, pickup) => ({
    zoneIds: zone ? [String(zone._id)] : [],
    name: zone?.name || zone?.zoneName || '',
    polygons: zone?.coordinates?.length >= 3 ? [zone.coordinates] : [],
    pickup,
});

const taxiArea = async (id) => {
    const ride = await Ride.findById(id).select('pickupLocation service_location_id').lean();
    if (!ride) throw new ValidationError('Ride not found');
    const pickup = toPoint(ride.pickupLocation?.coordinates);
    if (!pickup) return fromZone(null, null);
    const { findZoneByPickup } = await import('../taxi/services/matchingService.js');
    const zone = await findZoneByPickup(ride.pickupLocation.coordinates, { serviceLocationId: ride.service_location_id });
    const geometry = zone?.geometry;
    const rings = geometry?.type === 'MultiPolygon'
        ? geometry.coordinates.map((polygon) => polygon[0])
        : geometry?.coordinates?.length ? [geometry.coordinates[0]] : [];
    return {
        zoneIds: zone ? [String(zone._id)] : [],
        name: zone?.name || '',
        polygons: rings.map((ring) => ring.map(([longitude, latitude]) => ({ latitude, longitude }))),
        pickup,
    };
};

export const jobArea = async (service, id) => {
    if (service === 'taxi') return taxiArea(id);
    const { zoneAtPoint } = await import('../food/orders/services/order-dispatch.service.js');

    if (service === 'food') {
        const order = await FoodOrder.findOne(byIdOr(id, 'order_id')).select('zoneId restaurantId')
            .populate('restaurantId', 'location').lean();
        if (!order) throw new ValidationError('Order not found');
        const pickup = toPoint(order.restaurantId?.location?.coordinates);
        const zone = (order.zoneId && await FoodZone.findById(order.zoneId).lean())
            || (pickup && await zoneAtPoint(pickup.lat, pickup.lng));
        return fromZone(zone, pickup);
    }

    const order = await QuickOrder.findOne(byIdOr(id, 'orderId')).select('zoneId pickupPoints items').lean();
    if (!order) throw new ValidationError('Order not found');
    let pickup = (order.pickupPoints || []).map((p) => toPoint(p?.location?.coordinates)).find(Boolean);
    if (!pickup && order.items?.[0]?.sourceId) {
        const seller = await Seller.findById(order.items[0].sourceId).select('location').lean();
        pickup = toPoint(seller?.location?.coordinates);
    }
    const zone = pickup && (await zoneAtPoint(pickup.lat, pickup.lng, { quick: true })
        || await zoneAtPoint(pickup.lat, pickup.lng));
    const area = fromZone(zone || null, pickup || null);
    // Riders' profiles store Food zones, so those count for a Marketplace order too.
    const foodZone = pickup && await zoneAtPoint(pickup.lat, pickup.lng);
    area.zoneIds.push(...[order.zoneId, foodZone?._id].filter(Boolean).map(String));
    return area;
};

export const assertRiderInJobZone = async (service, id, riderId) => {
    if (!mongoose.Types.ObjectId.isValid(String(riderId))) throw new ValidationError('Delivery partner not available');
    const [area, rider] = await Promise.all([
        jobArea(service, id),
        FoodDeliveryPartner.findById(riderId).select(RIDER_AREA_FIELDS).lean(),
    ]);
    if (!rider || !isRiderInArea(rider, area)) {
        throw new ValidationError(`This driver is not in the order's zone${area.name ? ` (${area.name})` : ''}. Pick a driver from that zone.`);
    }
};
