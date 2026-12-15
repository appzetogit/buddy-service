import { findTopRiders, endTopRoundAfter } from './topRider.service.js';
import { stillInsideHuntWindow } from './dispatchWait.service.js';
import { isHeldFromRiders, RIDER_RELEASE_LEAD_MINUTES } from './order-lifecycle.policy.js';
import { riderOrders } from '../../delivery/services/riderOrderSources.js';
import mongoose from 'mongoose';
import { FoodOrder, FoodSettings } from '../models/order.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner, takesDeliveryService } from '../../delivery/models/deliveryPartner.model.js';
import { FoodDeliveryCashDeposit } from '../../delivery/models/foodDeliveryCashDeposit.model.js';
import { FoodDeliveryCashLimit } from '../../admin/models/deliveryCashLimit.model.js';
import { BuddyIdentity } from '../../../../core/identity/buddyIdentity.model.js';
import { ValidationError, NotFoundError } from '../../../../core/auth/errors.js';
import { logger } from '../../../../utils/logger.js';
import { config } from '../../../../config/env.js';
import { getIO, rooms } from '../../../../config/socket.js';
import { addOrderJob } from '../../../../queues/producers/order.producer.js';
import { haversineKm } from '../../../../core/location/haversine.util.js';
import { isPointInPolygon } from '../../../../utils/geo.js';
import { FoodZone } from '../../admin/models/zone.model.js';
import { QuickZone } from '../../../quick-commerce/models/quick_zone.model.js';
import { getRoadDistanceBatch } from '../../../../core/location/distance.service.js';
import {
  buildDeliverySocketPayload,
  buildOfferPushData,
  buildOrderIdentityFilter,
  notifyOwnersSafely,
  publish,
  MAX_DISPATCH_ATTEMPTS,
} from './order.helpers.js';
import { fetchRoadDistancesKm } from '../utils/googleMaps.js';
import { filterPartnersByOrderCapacity } from './rider-capacity.service.js';
import { filterPartnersByGig, gigPartnerIdsForTime } from '../../../common/gigs/gig.service.js';
import { ensureRestaurantCoordinates } from './restaurant-geo.service.js';
import { getRiderCashSummaries, riderCanTakeWork } from '../../delivery/services/riderCash.service.js';

/**
 * Candidate ordering: live riders first, then nearest.
 *
 * Used for every re-sort in the shortlist pipeline (straight-line, then road-distance
 * refinement) so a later sort cannot silently discard the presence ranking.
 */
/**
 * How long a `dispatch.dispatchingAt` lock is honoured before it is treated as abandoned.
 * Must exceed the worst-case runtime of tryAutoAssign (geo query + Distance Matrix + writes).
 */
const DISPATCH_LOCK_TTL_MS = 2 * 60 * 1000;

/**
 * The active service zone (Food, or Quick Commerce for QC jobs) containing a point, or null.
 * Dispatch and the rider's open-orders list use it so a job only reaches riders inside the
 * zone it was placed in - an Indore order must never ring a rider in Kashipur.
 */
export async function zoneAtPoint(lat, lng, { quick = false } = {}) {
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return null;
  const zones = await (quick ? QuickZone : FoodZone)
    .find({ isActive: { $ne: false } })
    .select('_id coordinates')
    .lean();
  return zones.find((z) => isPointInPolygon(Number(lat), Number(lng), z.coordinates || [])) || null;
}

const byPresenceThenDistance = (a, b) => {
  const aStale = Boolean(a?.stalePresence);
  const bStale = Boolean(b?.stalePresence);
  if (aStale !== bStale) return aStale ? 1 : -1;
  return a.distanceKm - b.distanceKm;
};

/**
 * Symmetric check to the taxi side: drop any delivery partner whose linked
 * BuddyIdentity says they're currently in taxi mode. Legacy partners without
 * an identityId are passed through unchanged.
 */
async function excludeTaxiModePartners(partners = []) {
  if (!partners.length) return partners;
  const partnerIds = partners.map((p) => p.partnerId || p._id).filter(Boolean);
  if (!partnerIds.length) return partners;

  const partnerDocs = await FoodDeliveryPartner.find({ _id: { $in: partnerIds } })
    .select('_id identityId')
    .lean();
  const identityByPartner = new Map(
    partnerDocs.map((d) => [String(d._id), d.identityId ? String(d.identityId) : null]),
  );

  const identityIds = [...new Set(partnerDocs.map((d) => d.identityId).filter(Boolean))];
  if (!identityIds.length) return partners;

  const taxiModeIds = await BuddyIdentity.find({
    _id: { $in: identityIds },
    activeService: 'taxi',
  })
    .select('_id')
    .lean();
  if (!taxiModeIds.length) return partners;
  const blocked = new Set(taxiModeIds.map((d) => String(d._id)));

  return partners.filter((p) => {
    const identityId = identityByPartner.get(String(p.partnerId || p._id));
    return !identityId || !blocked.has(identityId);
  });
}

/**
 * Strict cash gate (one rule for Food, Marketplace and Taxi, see riderCash.service.js): a rider at or over
 * the admin's cash limit gets NO new work until they deposit, and a cash (or COD remainder) order is
 * offered only to riders with enough headroom for it. No over-limit fallback. Fails open on error so a
 * lookup problem can never strand every order.
 */
async function filterPartnersByCashLimit(partners = [], options = {}) {
  if (!Array.isArray(partners) || partners.length === 0) return [];
  const requiredAmount = Math.max(0, Number(options.requiredAmount || 0));
  const idOf = (p) => String(p?.partnerId || p?._id || '');
  try {
    const summaries = await getRiderCashSummaries(partners.map(idOf), { excludeOrderId: options.excludeOrderId });
    return partners
      .filter((p) => riderCanTakeWork(summaries.get(idOf(p)), requiredAmount))
      .map((p) => {
        const s = summaries.get(idOf(p));
        return {
          ...p,
          availableCashLimit: s?.available == null ? Number.MAX_SAFE_INTEGER : s.available,
          allowOverLimit: false,
          requiredCashForOrder: requiredAmount,
        };
      });
  } catch (err) {
    logger.warn(`[CashLimit] filter failed, passing candidates through: ${err?.message || err}`);
    return partners.map((p) => ({ ...p, availableCashLimit: Number.MAX_SAFE_INTEGER, allowOverLimit: false, requiredCashForOrder: requiredAmount }));
  }
}

// An order burst used to read every online rider once PER ORDER. Orders placed within the same few
// seconds now share one read (and concurrent callers share the same in-flight query).
// shortcut: 3 s stale (a rider who just went offline can still get one offer), upgrade by moving to a geo query.
const ONLINE_RIDERS_TTL_MS = 3000;
const onlineRidersCache = new Map();
function loadOnlineRiders(serviceFilter, onlyIds) {
  const key = JSON.stringify([serviceFilter, onlyIds ? onlyIds.map(String) : null]);
  const hit = onlineRidersCache.get(key);
  if (hit && Date.now() - hit.at < ONLINE_RIDERS_TTL_MS) return hit.promise;
  const promise = FoodDeliveryPartner.find({
    availabilityStatus: "online",
    'selfieCheck.required': { $ne: true },
    ...serviceFilter,
    ...(onlyIds ? { _id: { $in: onlyIds } } : {}),
  })
    .select("_id status isVerified lastLat lastLng lastLocationAt name presence")
    .lean()
    .catch((err) => { onlineRidersCache.delete(key); throw err; });
  onlineRidersCache.set(key, { at: Date.now(), promise });
  if (onlineRidersCache.size > 50) onlineRidersCache.clear();
  return promise;
}

export async function listNearbyOnlineDeliveryPartners(
  restaurantId,
  {
    maxKm = 15,
    limit = 25,
    requiredAmount = 0,
    allowOverLimitFallback = true,
    service = null,
    excludeOrderId = null,
    // Scheduled order: only riders who booked the gig covering this time are candidates.
    gigAt = null,
    // Limit the search to these riders (top rated round); no "any online rider" fallback then.
    onlyIds = null,
  } = {},
) {
  // Order stacking: a rider may hold up to `maxConcurrentOrders` accepted jobs (default 2)
  // across Food + Quick Commerce. Anyone already at the limit is removed from every candidate
  // list below, so a full rider never even sees the offer. `excludeOrderId` keeps the order
  // being dispatched out of the tally, which matters on re-dispatch of an order the rider
  // already holds. Fails open - see rider-capacity.service.js.
  // Riders with a gig booked today only receive jobs inside their booked hours (see gig.service.js).
  const withFreeSlot = async (partners) =>
    filterPartnersByGig(
      await filterPartnersByOrderCapacity(partners, { excludeOrderId }),
      service === 'quickCommerce' ? 'quickCommerce' : 'food',
      { at: gigAt },
    );

  // Riders who opted out of this kind of job (food vs quick commerce) never see it.
  const serviceFilter = service ? takesDeliveryService(service) : {};
  // Quick Commerce approval is `isVerified`; `status` tracks the food side, so a
  // QC-only rider is `pending` there and would otherwise never get a QC job.
  const qcJob = service === 'quickCommerce';
  const approvedFor = (p) => p.status === 'approved' || (qcJob && p.isVerified === true);
  const approvedQuery = (statuses) =>
    qcJob ? { $or: [{ status: { $in: statuses } }, { isVerified: true }] } : { status: { $in: statuses } };
  let coordinates = null;
  if (restaurantId && restaurantId.location && Array.isArray(restaurantId.location.coordinates)) {
    coordinates = restaurantId.location.coordinates;
  } else if (restaurantId) {
    const rId = (restaurantId?._id || restaurantId).toString();
    const restaurant = await FoodRestaurant.findById(rId)
      .select("location")
      .lean();
    if (restaurant?.location?.coordinates?.length) {
      coordinates = restaurant.location.coordinates;
    }
  }

  // No pickup location means no way to tell which zone the job is in: leave it to the admin
  // rather than ringing every online rider in the country.
  if (!coordinates) return { restaurant: null, partners: [] };

  const [rLng, rLat] = coordinates;
  const allOnline = await loadOnlineRiders(serviceFilter, onlyIds);
  const zone = await zoneAtPoint(rLat, rLng, { quick: qcJob });

  const scored = [];
  const allowedStatuses = process.env.NODE_ENV === 'production' ? ['approved'] : ['approved', 'pending'];
  const STALE_GPS_MS = 10 * 60 * 1000;
  // A partner not seen on a socket for this long is probably a ghost: availabilityStatus says
  // 'online' but the app is killed. Rank them last rather than dropping them, so a presence
  // bug (or a partner on a flaky connection) can never starve dispatch.
  const STALE_PRESENCE_MS = 2 * 60 * 1000;

  const hasStalePresence = (p) => {
    const lastSeen = p?.presence?.lastSeenAt;
    // No presence recorded at all = a partner who has not connected since this shipped.
    // Treat as fresh so the rollout cannot silently de-rank the entire fleet.
    if (!lastSeen) return false;
    return Date.now() - new Date(lastSeen).getTime() > STALE_PRESENCE_MS;
  };

  for (const p of allOnline) {
    if (!allowedStatuses.includes(p.status) && !approvedFor(p)) continue;

    // Unknown position = unknown zone: never offered.
    if (p.lastLat == null || p.lastLng == null) continue;
    const d = haversineKm(rLat, rLng, p.lastLat, p.lastLng);
    // Only riders inside the pickup's zone (or within maxKm when the pickup is in no zone).
    if (zone ? !isPointInPolygon(p.lastLat, p.lastLng, zone.coordinates) : !(d <= maxKm)) continue;

    const stalePresence = hasStalePresence(p);
    const isStale = !p.lastLocationAt || (Date.now() - new Date(p.lastLocationAt).getTime()) > STALE_GPS_MS;
    if (isStale) {
      scored.push({ partnerId: p._id, distanceKm: 999, status: p.status, approved: approvedFor(p), stalePresence });
      continue;
    }

    if (Number.isFinite(d) && d <= maxKm) {
      scored.push({ partnerId: p._id, distanceKm: d, status: p.status, approved: approvedFor(p), lat: p.lastLat, lng: p.lastLng, stalePresence });
    }
  }

  // Live riders first, then by distance. Ghosts stay in the pool but sit at the back.
  scored.sort(byPresenceThenDistance);
  let picked = scored.slice(0, Math.max(1, limit));

  // Refine the already stale-filtered, straight-line-sorted shortlist with real
  // road distance (cached via Redis/memory). Bounded to `picked.length` (<= limit, default 25)
  // so this never balloons into a Distance Matrix call per online partner.
  const withCoords = picked.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (withCoords.length > 0) {
    const roadResults = await getRoadDistanceBatch(
      { lat: rLat, lng: rLng },
      withCoords.map((p) => ({ lat: p.lat, lng: p.lng })),
    );
    withCoords.forEach((p, i) => {
      if (roadResults[i]) {
        p.distanceKm = roadResults[i].meters / 1000;
        p.distanceSource = roadResults[i].source || 'road';
      }
    });
    picked = picked.slice().sort(byPresenceThenDistance);
  }

  if (picked.length === 0 && onlyIds) return { partners: [] };

  // Nobody in range inside the zone: the hunt widens the radius and retries; it never falls
  // back to riders outside the zone.
  if (picked.length === 0) return { partners: [] };

  const final = (config.env === 'production')
    ? picked.filter(p => p.approved)
    : picked;

  const cashEligibleFinal = await filterPartnersByCashLimit(final, {
    requiredAmount,
    allowOverLimitFallback,
    excludeOrderId,
  });
  const modeEligibleFinal = await excludeTaxiModePartners(cashEligibleFinal);
  const slotEligibleFinal = await withFreeSlot(modeEligibleFinal);

  return { partners: slotEligibleFinal };
}

export async function getDispatchSettings() {
  return { dispatchMode: "auto" };
}

export async function updateDispatchSettings(dispatchMode, adminId) {
  // Always set to auto
  await FoodSettings.findOneAndUpdate(
    { key: "dispatch" },
    {
      $set: {
        dispatchMode: "auto",
        updatedBy: { role: "ADMIN", adminId, at: new Date() },
      },
    },
    { upsert: true, new: true },
  );
  return getDispatchSettings();
}

/**
 * A scheduled order that no gig rider can take is parked for the admin: it stays active (the
 * restaurant keeps preparing it) but is neither hunted nor auto-cancelled until an admin assigns a rider.
 * Admins are told once, when it first parks.
 */
export async function parkScheduledOrderForAdmin(order, reason = 'no_gig_rider') {
  const FoodOrder = mongoose.model('FoodOrder');
  // Never undo an admin's pick.
  if (order?.dispatch?.assignedByAdmin && order?.dispatch?.deliveryPartnerId) return;
  const alreadyParked = Boolean(order?.dispatch?.needsAdminAssign);
  await FoodOrder.collection.updateOne(
    { _id: order._id },
    {
      $set: {
        'dispatch.status': 'unassigned',
        'dispatch.deliveryPartnerId': null,
        'dispatch.needsAdminAssign': true,
        'dispatch.needsAdminAssignReason': reason,
        ...(alreadyParked ? {} : { 'dispatch.needsAdminAssignAt': new Date() }),
      },
    },
  );
  if (alreadyParked) return;
  logger.warn(`[ScheduledOrders] Order ${order._id} has no gig rider for its slot; waiting for admin assignment.`);
  try {
    await notifyOwnersSafely([{ ownerType: 'ADMIN', ownerId: 'GLOBAL' }], {
      title: 'Scheduled order needs a driver',
      body: `Food order #${order.order_id || order._id} is scheduled and no rider booked a gig for that time. Please assign a driver.`,
      data: { type: 'scheduled_needs_driver', orderId: String(order._id), service: 'food' },
    });
  } catch (err) {
    logger.warn(`Admin notification failed: ${err.message}`);
  }
}

export async function tryAutoAssign(orderId, options = {}) {
  // Quick Commerce return pickups are SellerReturn documents, not Food orders.
  if (options.documentType === 'seller_return') {
    const { dispatchReturnPickup } = await import('../../../quick-commerce/services/returnDispatch.adapter.js');
    return dispatchReturnPickup(orderId, options);
  }
  const attempt = options.attempt || 1;
  const lockTimeout = 90000; // 90 seconds lock interval

  // Self-healing dispatch lock.
  //
  // `dispatchingAt` is cleared in a finally block, so a process that dies inside this function
  // leaves it set forever — and the selection query below used to require
  // `{ $exists: false }`, which made that order permanently undispatchable. Comparing against a
  // TTL instead means a crashed lock ages out on its own.
  const staleLockBefore = new Date(Date.now() - DISPATCH_LOCK_TTL_MS);
  const lockIsFree = {
    $or: [
      { 'dispatch.dispatchingAt': { $exists: false } },
      { 'dispatch.dispatchingAt': null },
      { 'dispatch.dispatchingAt': { $lt: staleLockBefore } },
    ],
  };

  const dispatchableStatuses = new Set([
    'created',
    'confirmed',
    'preparing',
    'ready_for_pickup',
    'ready',
    'picked_up',
  ]);

  const isObjectId = mongoose.Types.ObjectId.isValid(orderId);
  const FoodOrder = mongoose.model('FoodOrder');

  // Every road to the riders passes here, so this is where a scheduled order waits for its time.
  const scheduled = isObjectId
    ? await FoodOrder.findOne({ _id: orderId, scheduledAt: { $ne: null } })
      .select('scheduledAt fulfillment orderStatus dispatch')
      .lean()
    : null;
  if (scheduled) {
    if (isHeldFromRiders(scheduled)) return null;
    if (!scheduled.dispatch?.riderReleasedAt) {
      await FoodOrder.collection.updateOne({ _id: scheduled._id }, { $set: { 'dispatch.riderReleasedAt': new Date() } });
    }
    const picked = scheduled.dispatch?.preassignedPartnerId;
    if (picked && !scheduled.dispatch?.deliveryPartnerId) {
      try {
        const { assignDeliveryPartnerAdmin } = await import('./order.service.js');
        return await assignDeliveryPartnerAdmin(String(scheduled._id), String(picked), null);
      } catch (err) {
        logger.warn(`[ScheduledOrders] Pre-assigned rider could not be set for ${scheduled._id}: ${err.message}`);
      }
    }
  }

  const order = await FoodOrder.findOneAndUpdate(
    {
      _id: isObjectId ? new mongoose.Types.ObjectId(orderId) : null,
      orderStatus: { $in: Array.from(dispatchableStatuses) },
      $and: [
        {
          $or: [
            { 'dispatch.status': 'unassigned' },
            {
              'dispatch.status': 'assigned',
              'dispatch.acceptedAt': { $exists: false },
              'dispatch.assignedAt': { $lt: new Date(Date.now() - lockTimeout) }
            }
          ],
        },
        lockIsFree,
        // A scheduled order the admin gave to a rider is theirs until they act on it.
        { $nor: [{ 'dispatch.assignedByAdmin': true, 'dispatch.deliveryPartnerId': { $ne: null }, scheduledAt: { $ne: null } }] },
      ],
    },
    {
      $set: { 'dispatch.dispatchingAt': new Date() }
    },
    { new: true }
  ).populate(['restaurantId', 'userId', 'zoneId']);

  if (!order) {
    logger.info(`tryAutoAssign: Skip for ${orderId} (not dispatchable, already dispatching, accepted, or lock active).`);
    return null;
  }

  try {
    const topUntil = order.dispatch?.topRiderUntil;
    if (topUntil && topUntil > new Date() && (order.dispatch.offeredTo || []).some((o) => o.action === 'offered')) {
      await FoodOrder.collection.updateOne({ _id: order._id }, { $set: { 'dispatch.status': 'offered' } });
      return order;
    }
    // Scheduled order: only riders who booked the gig covering its time get it. Nobody booked ->
    // it waits in the admin panel for a manual assignment (never hunted wide, never auto-cancelled).
    if (order.scheduledAt) {
      const gigRiders = await gigPartnerIdsForTime('food', order.scheduledAt);
      if (gigRiders.size === 0) {
        await parkScheduledOrderForAdmin(order, 'no_gig_rider');
        return order;
      }
    }
    const offeredIds = (order.dispatch?.offeredTo || []).map(o => o.partnerId.toString());
    const paymentMethod = String(order.payment?.method || 'cash').toLowerCase();
    const isCashOrder = paymentMethod === 'cash' || paymentMethod === 'cod';
    const requiredAmount = isCashOrder ? Number(order.payment?.amountDue ?? order.pricing?.total ?? 0) : 0;

    // RADIUS EXPANSION LOGIC
    const isPriority = ['confirmed', 'preparing', 'ready_for_pickup', 'ready'].includes(order.orderStatus);

    let maxKm = 15;
    if (isPriority) {
      maxKm = 60;
    } else {
      if (attempt === 2) maxKm = 25;
      if (attempt === 3) maxKm = 40;
      if (attempt >= 4) maxKm = 60;
    }

    const searchOptions = {
      maxKm,
      limit: 15,
      requiredAmount,
      allowOverLimitFallback: true,
      service: 'food',
      // This order must not count against a rider's stacking limit while we hunt for them.
      excludeOrderId: order._id,
      ...(order.scheduledAt ? { gigAt: order.scheduledAt } : {}),
    };

    const restaurant = order.restaurantId || {};
    let pickupCoordinates = null;
    if (Array.isArray(restaurant.location?.coordinates) && restaurant.location.coordinates.length >= 2) {
      pickupCoordinates = restaurant.location.coordinates;
    } else if (restaurant.location?.longitude != null && restaurant.location?.latitude != null) {
      pickupCoordinates = [Number(restaurant.location.longitude), Number(restaurant.location.latitude)];
    } else {
      // No coordinates stored: the model drops `location` outright when an address could not be
      // geocoded. Backfill it now (cached, persisted, once per restaurant) rather than ranking
      // riders from [0, 0) - Null Island put every rider thousands of km away, which collapsed
      // dispatch to the "any online partner" fallback and shipped an offer with no distance.
      const geo = await ensureRestaurantCoordinates(restaurant._id || restaurant);
      if (geo) pickupCoordinates = [geo.lng, geo.lat];
    }

    // The populated `order.restaurantId` was read before any backfill, so the offer payload
    // would still ship without a pickup point on the very dispatch that healed it. Build the
    // payload from a plain copy carrying the resolved point instead of mutating the populated
    // Mongoose document.
    const restaurantForPayload = pickupCoordinates
      ? {
        ...(restaurant?.toObject ? restaurant.toObject() : restaurant),
        location: {
          ...(restaurant?.location?.toObject ? restaurant.location.toObject() : (restaurant?.location || {})),
          type: 'Point',
          coordinates: pickupCoordinates,
          latitude: pickupCoordinates[1],
          longitude: pickupCoordinates[0],
        },
      }
      : restaurant;

    const pickupTarget = {
      // `_id` matters: without `location` below, listNearbyOnlineDeliveryPartners falls back to
      // looking the restaurant up by id, and it reads `_id` (not `entityId`) to do so.
      _id: restaurant._id || restaurant,
      entityId: restaurant._id || restaurant,
      entityName: restaurant.restaurantName || restaurant.name || 'Food Restaurant',
      // Omit `location` entirely when still unknown: listNearbyOnlineDeliveryPartners then takes
      // its documented no-coordinates path instead of measuring from Null Island.
      ...(pickupCoordinates ? { location: { type: 'Point', coordinates: pickupCoordinates } } : {}),
    };

    // The very first offer of an order goes to top rated riders near the restaurant, if any.
    const top = offeredIds.length === 0
      ? await findTopRiders(listNearbyOnlineDeliveryPartners, pickupTarget, searchOptions)
      : { riders: [] };
    const isTopRound = top.riders.length > 0;
    const partners = isTopRound
      ? top.riders
      : (await listNearbyOnlineDeliveryPartners(pickupTarget, searchOptions)).partners;
    const offerSeconds = isTopRound ? top.settings.waitSeconds : 60;

    // TIERED ALERT LOGIC
    const isPhase2 = attempt >= 3;
    const isPhase3 = attempt >= 6; // ~6 minutes

    if (isPhase3) {
      logger.error(`[CRITICAL] Order ${order._id} unassigned for ${attempt} mins. Triggering Admin Alert (Phase 3).`);
      try {
        await notifyOwnersSafely(
          [{ ownerType: 'ADMIN', ownerId: 'GLOBAL' }],
          {
            title: 'Unassigned Food Order Crisis!',
            body: `Food Order #${order.order_id || order._id} has not been picked up for 5+ minutes.`,
            data: { type: 'admin_alert_unassigned', orderId: order._id.toString() }
          }
        );
      } catch (err) {
        logger.warn(`Admin notification failed: ${err.message}`);
      }
    }

    const eligible = partners.filter(p => !offeredIds.includes(p.partnerId.toString()));

    if (eligible.length === 0) {
      logger.info(`tryAutoAssign: No NEW eligible partners in ${maxKm}km for order ${order._id}. Restarting hunt...`);

      // The attempt cap only ends the hunt once the admin's time limit (or the queue time) has passed.
      if (attempt >= MAX_DISPATCH_ATTEMPTS && !(await stillInsideHuntWindow(order))) {
        try {
          const { cancelOrderNoDriverFound } = await import('./order.service.js');
          await cancelOrderNoDriverFound(order._id.toString());
        } catch (err) {
          logger.error(`tryAutoAssign: cancelOrderNoDriverFound failed for ${order._id}: ${err.message}`);
        }
        return order;
      }

      if (partners.length > 0) {
        const payload = buildDeliverySocketPayload(order, restaurantForPayload);
        // Re-broadcast to the already-offered pool. Through publish() so it is durable and so
        // it works from the BullMQ worker, where getIO() is null.
        const distanceByPartner = new Map(
          partners.map((p) => [String(p.partnerId), p.distanceKm]),
        );
        await publish(
          'new_order_available',
          payload,
          partners.map((p) => ({ kind: 'DELIVERY_PARTNER', id: p.partnerId })),
          {
            orderMongoId: order._id,
            payloadFor: (r) => ({
              ...payload,
              pickupDistanceKm: distanceByPartner.get(String(r.id)),
            }),
          },
        );
      }

      // Re-queue itself to keep trying
      await addOrderJob({
        action: 'DISPATCH_TIMEOUT_CHECK',
        orderMongoId: order._id.toString(),
        orderId: order._id.toString(),
        attempt: attempt + 1
      }, { delay: 30000 }); // Retry faster (30s) if no one found

      return order;
    }

    const payload = { ...buildDeliverySocketPayload(order, restaurantForPayload), offerTimeoutSec: offerSeconds };

    const phase1Batch = eligible.slice(0, Math.min(3, eligible.length));

    // Everyone this attempt offers to. Phase 2 is the wide broadcast that exists precisely
    // because nobody accepted, so it needs the same reach as phase 1 — not less.
    const offerBatch = isTopRound || isPhase2 ? eligible : phase1Batch;

    if (isPhase2) {
      logger.info(`[Phase 2] Broadcasting order ${order._id} to ${eligible.length} riders.`);
    } else if (phase1Batch[0]) {
      const lead = phase1Batch[0];
      logger.info(`[Phase 1] Offering order ${order._id} to ${phase1Batch.length} riders (lead ${lead.partnerId}, ${lead.distanceKm}km)`);
    }

    // Through publish() so the offer lands in the durable outbox before it is emitted. This is
    // the event a rider most needs to recover after being offline, and until now it had no
    // durable record at all — a missed `new_order` was simply gone.
    //
    // pickupDistanceKm is per-rider, so the live payload is overridden per recipient while the
    // stored event keeps the base payload. The emitted shape is unchanged.
    const distanceByPartner = new Map(
      offerBatch.map((p) => [String(p.partnerId), p.distanceKm]),
    );
    await publish(
      'new_order',
      payload,
      offerBatch.map((p) => ({ kind: 'DELIVERY_PARTNER', id: p.partnerId })),
      {
        orderMongoId: order._id,
        alsoEmit: ['new_order_available'],
        payloadFor: (r) => ({
          ...payload,
          pickupDistanceKm: distanceByPartner.get(String(r.id)),
        }),
      },
    );

    // Push to EVERY rider in the batch, not just the lead. A socket emit only reaches a rider
    // whose app is foregrounded and connected; a rider with a backgrounded or killed app is
    // reachable by FCM alone. Previously phase 1 pushed to the lead only and phase 2 pushed to
    // nobody, so an offline rider could never learn about an offer.
    //
    // Fire-and-forget: notifyOwnersSafely fans out sequentially, and dispatch must not block on
    // it. `eligible` is bounded by searchOptions.limit (15), so the fan-out stays small.
    if (offerBatch.length > 0) {
      const pushTargets = offerBatch.map((p) => ({
        ownerType: 'DELIVERY_PARTNER',
        ownerId: p.partnerId,
      }));
      void notifyOwnersSafely(pushTargets, {
        title: 'New order available!',
        body: `You have ${offerSeconds} seconds to accept Order #${order.order_id || order._id}.`,
        // Time-critical offer: ring through on a killed app.
        ring: true,
        // Ring every device this rider has registered (phone + web dashboard), rather than the
        // single most-recent token. An offer is worth the duplicate; the client dedupes by
        // order id within ALERT_DEDUPE_MS.
        sendToAllDevices: true,
        data: { ...buildOfferPushData(payload), orderId: order._id.toString() },
      }).catch((err) => {
        logger.warn(`Dispatch push fan-out failed for order ${order._id}: ${err.message}`);
      });
    }

    // Record exactly who was offered — same list that was emitted/pushed to above.
    const offeredToEntries = offerBatch.map(p => ({
      partnerId: p.partnerId,
      at: new Date(),
      action: 'offered',
      allowOverLimit: Boolean(p.allowOverLimit),
      requiredCashForOrder: Number(p.requiredCashForOrder || requiredAmount || 0),
      // 0 = the top rated round, so the normal ladder still starts at attempt 1 after it.
      attemptNumber: isTopRound ? 0 : attempt,
      radiusKm: isTopRound ? top.settings.radiusKm : maxKm,
    }));

    order.dispatch = order.dispatch || {};
    order.dispatch.status = 'offered'; // Set status to 'offered' during active offer attempt
    order.dispatch.deliveryPartnerId = null;
    order.dispatch.offeredTo = order.dispatch.offeredTo || [];
    order.dispatch.offeredTo.push(...offeredToEntries);

    const updateRes = await mongoose.connection.db.collection('food_orders').updateOne(
      { _id: order._id },
      {
        $set: {
          'dispatch.status': 'offered',
          'dispatch.deliveryPartnerId': null,
          'dispatch.needsAdminAssign': false,
          'dispatch.assignedByAdmin': false,
          'dispatch.topRiderUntil': isTopRound ? new Date(Date.now() + offerSeconds * 1000) : null
        },
        $push: {
          'dispatch.offeredTo': { $each: offeredToEntries }
        }
      }
    );
    if (isTopRound) {
      endTopRoundAfter(offerSeconds, FoodOrder, order._id, () => tryAutoAssign(order._id, { attempt: 1 }));
      return order;
    }

    // Re-check in 60s
    await addOrderJob({
      action: 'DISPATCH_TIMEOUT_CHECK',
      orderMongoId: order._id.toString(),
      orderId: order._id.toString(),
      attempt: attempt + 1
    }, { delay: 60000 });

    return order;
  } finally {
    await mongoose.connection.db.collection('food_orders').updateOne(
      { _id: order._id },
      { $unset: { 'dispatch.dispatchingAt': '' } }
    );
  }
}


export async function processDispatchTimeout(orderId, partnerId, options = {}) {
  const FoodOrder = mongoose.model('FoodOrder');

  const order = await FoodOrder.findById(orderId);
  if (!order) return;

  const jobAttempt = Number(options.attempt || 0);
  const nextAttempt = jobAttempt > 0
    ? jobAttempt
    : (order.dispatch?.offeredTo?.length || 0) + 1;

  if (nextAttempt >= MAX_DISPATCH_ATTEMPTS && !(await stillInsideHuntWindow(order))) {
    try {
      const { cancelOrderNoDriverFound } = await import('./order.service.js');
      await cancelOrderNoDriverFound(order._id.toString());
    } catch (err) {
      logger.error(`processDispatchTimeout: cancelOrderNoDriverFound failed for ${orderId}: ${err.message}`);
    }
    return;
  }

  const stillAssigned = order.dispatch?.status === 'assigned' &&
    String(order.dispatch?.deliveryPartnerId) === String(partnerId) &&
    !order.dispatch?.acceptedAt;

  if (stillAssigned) {
    logger.info(`Dispatch timeout for partner ${partnerId} on order ${orderId}. Re-trying hunt...`);

    // Use the id straight off the doc rather than re-casting `partnerId`: stillAssigned has
    // already proven they are equal, and this cannot throw on a malformed input.
    const timedOutPartnerId = order.dispatch.deliveryPartnerId;

    order.dispatch.status = 'unassigned';
    order.dispatch.deliveryPartnerId = null;

    // Mark just this partner's offer in place with an array filter.
    //
    // This used to read `offeredTo`, mutate it in memory and `$set` the whole array back — so
    // two overlapping timeout jobs for the same order silently lost one another's writes, and a
    // rider who had already declined could be re-offered indefinitely while a fresh rider was
    // skipped. A positional update touches only the matching element.
    await mongoose.connection.db.collection('food_orders').updateOne(
      { _id: order._id },
      {
        $set: {
          'dispatch.status': 'unassigned',
          'dispatch.deliveryPartnerId': null,
          'dispatch.offeredTo.$[offer].action': 'timeout',
        }
      },
      {
        arrayFilters: [
          { 'offer.partnerId': timedOutPartnerId, 'offer.action': 'offered' },
        ],
      }
    );

    await tryAutoAssign(order._id, { attempt: nextAttempt });
  } else if (order.dispatch?.status === 'unassigned' || order.dispatch?.status === 'offered') {
    await tryAutoAssign(order._id, { attempt: nextAttempt });
  }
}


export async function resendDeliveryNotificationRestaurant(orderId, restaurantId) {
  const identity = buildOrderIdentityFilter(orderId);
  const order = await FoodOrder.findOne({
    ...identity,
    restaurantId: new mongoose.Types.ObjectId(restaurantId),
  });

  if (!order) throw new NotFoundError('Order not found');

  const activeStatuses = ['confirmed', 'preparing', 'ready_for_pickup', 'ready'];
  if (!activeStatuses.includes(order.orderStatus)) {
    throw new ValidationError(`Cannot resend notification for order in status: ${order.orderStatus}`);
  }

  if (order.dispatch?.status === 'accepted') {
    throw new ValidationError('A delivery partner has already accepted this order.');
  }
  if (isHeldFromRiders(order)) {
    throw new ValidationError(`Riders get this scheduled order ${RIDER_RELEASE_LEAD_MINUTES} minutes before its slot.`);
  }

  const paymentMethod = String(order.payment?.method || 'cash').toLowerCase();
  const requiredAmount = paymentMethod === 'cash' ? Number(order?.payment?.amountDue ?? order?.pricing?.total ?? 0) : 0;
  const preview = await listNearbyOnlineDeliveryPartners(order.restaurantId, {
    maxKm: 15,
    limit: 15,
    requiredAmount,
    allowOverLimitFallback: true,
    service: 'food',
  });
  const shortlistedCount = Array.isArray(preview?.partners) ? preview.partners.length : 0;

  order.dispatch.status = 'unassigned';
  order.dispatch.deliveryPartnerId = null;
  order.dispatch.offeredTo = [];
  await order.save();

  await tryAutoAssign(order._id);

  const refreshed = await FoodOrder.findById(order._id)
    .select('dispatch.offeredTo dispatch.status dispatch.deliveryPartnerId')
    .lean();
  const notifiedCount = Array.isArray(refreshed?.dispatch?.offeredTo)
    ? refreshed.dispatch.offeredTo.filter((entry) => entry?.action === 'offered').length
    : 0;
  const notifiedPartnerIds = Array.isArray(refreshed?.dispatch?.offeredTo)
    ? refreshed.dispatch.offeredTo
        .filter((entry) => entry?.action === 'offered' && entry?.partnerId)
        .map((entry) => String(entry.partnerId))
    : [];
  const io = getIO();
  const connectedSocketCount = io
    ? notifiedPartnerIds.reduce((count, pid) => {
        const roomName = rooms.delivery(pid);
        const roomSize = io?.sockets?.adapter?.rooms?.get(roomName)?.size || 0;
        return count + roomSize;
      }, 0)
    : 0;

  return {
    success: true,
    notifiedCount,
    shortlistedCount,
    requiredAmount,
    connectedSocketCount,
    dispatchStatus: refreshed?.dispatch?.status || 'unassigned',
  };
}
