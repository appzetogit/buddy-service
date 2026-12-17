import { notifyOwnerSafely } from './firebase.service.js';
import { getRedisClient } from '../../config/redis.js';
import { haversineMeters } from '../location/haversine.util.js';
import { logger } from '../../utils/logger.js';
import mongoose from 'mongoose';
import { config } from '../../config/env.js';
import { sendWhatsappArriving } from '../../utils/whatsapp.js';

const ARRIVING_SOON_THRESHOLD_MINUTES = 5;
const DEDUP_TTL_SECONDS = 24 * 60 * 60;
const DEFAULT_CITY_SPEED_MPS = 7.5; // ~27 km/h
const ROAD_FACTOR = 1.25;

// In-memory fallback when Redis is unavailable (capped to prevent unbounded growth).
const localSentKeys = new Set();

const claimOnce = async (dedupKey) => {
  const redisKey = `arriving_soon:v1:${dedupKey}`;
  try {
    const redis = getRedisClient?.();
    if (redis && redis.isOpen) {
      const res = await redis.set(redisKey, '1', { NX: true, EX: DEDUP_TTL_SECONDS });
      return res === 'OK';
    }
  } catch {
    // fall through to in-memory dedup
  }
  if (localSentKeys.has(redisKey)) return false;
  if (localSentKeys.size > 20000) localSentKeys.clear();
  localSentKeys.add(redisKey);
  return true;
};

export const estimateEtaMinutes = ({ fromLat, fromLng, toLat, toLng, speedMps, clientEtaMinutes }) => {
  const fLat = Number(fromLat);
  const fLng = Number(fromLng);
  const tLat = Number(toLat);
  const tLng = Number(toLng);
  if (![fLat, fLng, tLat, tLng].every(Number.isFinite)) return null;

  const meters = haversineMeters({ lat: fLat, lng: fLng }, { lat: tLat, lng: tLng });
  if (!Number.isFinite(meters)) return null;

  const speed = Number.isFinite(Number(speedMps)) && Number(speedMps) > 1.5
    ? Math.min(18, Number(speedMps))
    : DEFAULT_CITY_SPEED_MPS;
  const serverMins = Math.max(1, Math.ceil((meters * ROAD_FACTOR) / speed / 60));

  const clientMins = Number(clientEtaMinutes);
  if (Number.isFinite(clientMins) && clientMins > 0 && clientMins <= ARRIVING_SOON_THRESHOLD_MINUTES && meters <= 3500) {
    return Math.max(1, Math.ceil(clientMins));
  }
  return serverMins;
};

const WA_TEMPLATE = {
  food: () => config.whatsapp.arrivingFoodTemplate,
  quick_commerce: () => config.whatsapp.arrivingMarketTemplate,
  taxi_ride: () => config.whatsapp.arrivingRideTemplate,
  taxi_parcel_pickup: () => config.whatsapp.arrivingRideTemplate,
};

// The order number customers see: SB + digits (same as the KOT), taxi keeps its short booking code.
const shownId = (id) => String(id || '').replace(/^FOD-/i, 'SB');

/** WhatsApp "rider is 5 minutes away", once per trip. Never throws, never delays the push. */
const sendArrivingWhatsapp = async ({ moduleKey, dedupKey, userId, orderCode, partnerId }) => {
  try {
    const template = WA_TEMPLATE[moduleKey]?.();
    if (!template || !partnerId) return;
    if (!(await claimOnce(`wa:${dedupKey}`))) return;
    const FoodUser = mongoose.models.FoodUser;
    if (!FoodUser) return;
    const { FoodDeliveryPartner } = await import('../../modules/food/delivery/models/deliveryPartner.model.js');
    const [user, rider] = await Promise.all([
      FoodUser.findById(userId).select('name phone').lean(),
      FoodDeliveryPartner.findById(partnerId).select('name vehicleNumber taxiVehicleNumber').lean(),
    ]);
    if (!user?.phone) return;
    const taxi = moduleKey.startsWith('taxi');
    await sendWhatsappArriving({
      phone: user.phone,
      name: user.name,
      riderName: rider?.name,
      vehicle: (taxi ? rider?.taxiVehicleNumber : '') || rider?.vehicleNumber || rider?.taxiVehicleNumber,
      orderId: orderCode,
      template,
    });
  } catch (err) {
    logger.warn(`[ArrivingSoon] WhatsApp failed for ${dedupKey}: ${err?.message || err}`);
  }
};

const buildArrivingSoonCopy = (moduleKey, etaMinutes) => {
  const mins = Math.max(1, Math.min(ARRIVING_SOON_THRESHOLD_MINUTES, Math.round(Number(etaMinutes) || 5)));
  const minLabel = mins === 1 ? '1 min' : `${mins} mins`;

  switch (moduleKey) {
    case 'food':
      return {
        title: `Food Order Arriving in ~${minLabel}!`,
        body: `Your Buddy delivery partner is ~${minLabel} away with your food order. Please be ready to receive your order and attend the rider's call. Thank you for ordering with Buddy!`,
      };
    case 'quick_commerce':
      return {
        title: `Order Arriving in ~${minLabel}!`,
        body: `Your Buddy delivery partner is ~${minLabel} away with your Quick Commerce order. Please be ready to collect your items and attend the rider's call. Thank you for shopping with Buddy!`,
      };
    case 'taxi_ride':
      return {
        title: `Captain Arriving in ~${minLabel}!`,
        body: `Your Buddy captain is ~${minLabel} away from your pickup point. Please be ready at the pickup location and attend the driver's call. Thank you for riding with Buddy!`,
      };
    case 'taxi_parcel_pickup':
      return {
        title: `Parcel Rider Arriving in ~${minLabel}!`,
        body: `Your Buddy parcel partner is ~${minLabel} away from pickup. Please keep your parcel ready and attend the rider's call. Thank you for choosing Buddy!`,
      };
    case 'taxi_parcel_drop':
      return {
        title: `Parcel Arriving in ~${minLabel}!`,
        body: `Your Buddy parcel partner is ~${minLabel} away from the drop location. Please be ready to receive the parcel and attend the rider's call. Thank you for choosing Buddy!`,
      };
    default:
      return {
        title: `Buddy Partner Arriving in ~${minLabel}!`,
        body: `Your Buddy partner is ~${minLabel} away. Please be ready and attend the call. Thank you for choosing Buddy!`,
      };
  }
};

/**
 * Check driver ETA to target and send a ONE-TIME push + in-app notification
 * when the driver is <= 5 minutes away. Fire-and-forget safe.
 */
export const maybeNotifyArrivingSoon = async ({
  moduleKey,
  dedupKey,
  userId,
  orderId,
  fromLat,
  fromLng,
  toLat,
  toLng,
  speedMps,
  clientEtaMinutes,
  emitInApp,
  whatsapp,
} = {}) => {
  try {
    if (!userId || !orderId || !dedupKey) return false;

    const etaMinutes = estimateEtaMinutes({
      fromLat,
      fromLng,
      toLat,
      toLng,
      speedMps,
      clientEtaMinutes,
    });
    if (!Number.isFinite(etaMinutes) || etaMinutes <= 0 || etaMinutes > ARRIVING_SOON_THRESHOLD_MINUTES) {
      return false;
    }

    const acquired = await claimOnce(dedupKey);
    if (!acquired) return false;

    const { title, body } = buildArrivingSoonCopy(moduleKey, etaMinutes);
    const eventPayload = {
      type: 'arriving_soon',
      module: moduleKey,
      orderId: String(orderId),
      etaMinutes,
      title,
      body,
      sentAt: new Date().toISOString(),
    };

    if (typeof emitInApp === 'function') {
      try {
        emitInApp(eventPayload);
      } catch {
        // non-fatal
      }
    }

    await notifyOwnerSafely(
      { ownerType: 'USER', ownerId: String(userId) },
      {
        title,
        body,
        data: {
          type: 'arriving_soon',
          module: String(moduleKey),
          orderId: String(orderId),
          etaMinutes: String(etaMinutes),
        },
      },
    );

    if (whatsapp?.partnerId) {
      void sendArrivingWhatsapp({ moduleKey, dedupKey, userId, orderCode: whatsapp.orderCode, partnerId: whatsapp.partnerId });
    }

    logger.info(`[ArrivingSoon] Sent ${moduleKey} notification for ${orderId} (eta=${etaMinutes}m)`);
    return true;
  } catch (err) {
    logger.warn(`[ArrivingSoon] Failed for ${dedupKey}: ${err?.message || err}`);
    return false;
  }
};

// Short-lived target cache (30s) so 2-second GPS ticks don't query MongoDB repeatedly.
const orderTargetCache = new Map();

const extractPointLatLng = (loc) => {
  if (!loc) return null;
  if (Array.isArray(loc.coordinates) && loc.coordinates.length === 2) {
    const [lng, lat] = loc.coordinates.map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  const lat = Number(loc.latitude ?? loc.lat);
  const lng = Number(loc.longitude ?? loc.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  return null;
};

/**
 * Food & Quick Commerce: check if rider on drop leg is <= 5 mins from customer's deliveryAddress.
 */
export const checkFoodOrQuickArrivingSoon = async ({
  orderId,
  lat,
  lng,
  speed,
  clientEtaMinutes,
  emitInApp,
} = {}) => {
  try {
    const rawId = String(orderId || '').trim();
    if (!rawId) return false;

    const now = Date.now();
    let target = orderTargetCache.get(rawId);
    if (!target || target.expiresAt < now) {
      let resolved = null;
      const { FoodOrder } = await import('../../modules/food/orders/models/order.model.js');
      const isObjId = /^[0-9a-fA-F]{24}$/.test(rawId);
      const foodOrder = await FoodOrder.findOne(
        isObjId ? { _id: rawId } : { $or: [{ orderId: rawId }, { order_id: rawId }] },
      )
        .select('_id userId orderStatus deliveryAddress order_id orderId dispatch.deliveryPartnerId')
        .lean();

      if (foodOrder) {
        const pt = extractPointLatLng(foodOrder.deliveryAddress?.location || foodOrder.deliveryAddress);
        resolved = {
          moduleKey: 'food',
          orderId: String(foodOrder._id),
          userId: foodOrder.userId ? String(foodOrder.userId) : '',
          partnerId: foodOrder.dispatch?.deliveryPartnerId ? String(foodOrder.dispatch.deliveryPartnerId) : '',
          orderCode: shownId(foodOrder.order_id || foodOrder.orderId || foodOrder._id),
          isDropLeg: ['picked_up', 'reached_drop'].includes(String(foodOrder.orderStatus || '').toLowerCase()),
          toLat: pt?.lat,
          toLng: pt?.lng,
          expiresAt: now + 30_000,
        };
      } else {
        const { QuickOrder } = await import('../../modules/quick-commerce/models/order.model.js');
        const quickOrder = await QuickOrder.findOne(
          isObjId ? { _id: rawId } : { orderId: rawId },
        )
          .select('_id userId orderStatus deliveryAddress orderId dispatch.deliveryPartnerId')
          .lean();
        if (quickOrder) {
          const pt = extractPointLatLng(quickOrder.deliveryAddress?.location || quickOrder.deliveryAddress);
          resolved = {
            moduleKey: 'quick_commerce',
            orderId: String(quickOrder._id),
            userId: quickOrder.userId ? String(quickOrder.userId) : '',
            partnerId: quickOrder.dispatch?.deliveryPartnerId ? String(quickOrder.dispatch.deliveryPartnerId) : '',
            orderCode: shownId(quickOrder.orderId || quickOrder._id),
            isDropLeg: ['picked_up', 'out_for_delivery', 'reached_drop'].includes(String(quickOrder.orderStatus || '').toLowerCase()),
            toLat: pt?.lat,
            toLng: pt?.lng,
            expiresAt: now + 30_000,
          };
        }
      }
      if (orderTargetCache.size > 5000) orderTargetCache.clear();
      target = resolved || { expiresAt: now + 30_000 };
      orderTargetCache.set(rawId, target);
    }

    if (!target?.isDropLeg || !target.userId || !Number.isFinite(target.toLat) || !Number.isFinite(target.toLng)) {
      return false;
    }

    return await maybeNotifyArrivingSoon({
      moduleKey: target.moduleKey,
      dedupKey: `${target.moduleKey}:${target.orderId}`,
      userId: target.userId,
      orderId: target.orderId,
      fromLat: lat,
      fromLng: lng,
      toLat: target.toLat,
      toLng: target.toLng,
      speedMps: speed,
      clientEtaMinutes,
      emitInApp,
      whatsapp: { partnerId: target.partnerId, orderCode: target.orderCode },
    });
  } catch {
    return false;
  }
};

/**
 * Taxi (Ride & Parcel): check if driver is <= 5 mins from pickup (or drop for active parcel).
 */
export const checkTaxiArrivingSoon = async ({
  rideId,
  lat,
  lng,
  speed,
  emitInApp,
} = {}) => {
  try {
    const rawId = String(rideId || '').trim();
    if (!rawId) return false;

    const { Ride } = await import('../../modules/taxi/user/models/Ride.js');
    const ride = await Ride.findById(rawId)
      .select('userId driverId serviceType liveStatus pickupLocation dropLocation parcel.pickupStops')
      .lean();
    if (!ride?.userId) return false;

    const liveStatus = String(ride.liveStatus || '').toLowerCase();
    const isParcel = String(ride.serviceType || '').toLowerCase() === 'parcel';

    let moduleKey = null;
    let targetPoint = null;
    let dedupKey = null;

    if (['accepted', 'arriving'].includes(liveStatus)) {
      moduleKey = isParcel ? 'taxi_parcel_pickup' : 'taxi_ride';
      const stops = Array.isArray(ride.parcel?.pickupStops) ? ride.parcel.pickupStops : [];
      const activeStop = stops.find((s) => s.status !== 'picked_up') || null;
      targetPoint = extractPointLatLng(activeStop?.location || ride.pickupLocation);
      dedupKey = activeStop
        ? `${moduleKey}:${rawId}:stop:${activeStop.stopIndex}`
        : `${moduleKey}:${rawId}`;
    } else if (isParcel && liveStatus === 'started') {
      moduleKey = 'taxi_parcel_drop';
      targetPoint = extractPointLatLng(ride.dropLocation);
      dedupKey = `${moduleKey}:${rawId}`;
    }

    if (!moduleKey || !targetPoint) return false;

    return await maybeNotifyArrivingSoon({
      moduleKey,
      dedupKey,
      userId: String(ride.userId),
      orderId: rawId,
      fromLat: lat,
      fromLng: lng,
      toLat: targetPoint.lat,
      toLng: targetPoint.lng,
      speedMps: speed,
      emitInApp,
      whatsapp: { partnerId: ride.driverId ? String(ride.driverId) : '', orderCode: rawId.slice(-6).toUpperCase() },
    });
  } catch {
    return false;
  }
};
