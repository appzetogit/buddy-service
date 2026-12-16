import { FoodDeliveryPartner } from '../../food/delivery/models/deliveryPartner.model.js';
import { listNearbyOnlineDeliveryPartners } from '../../food/orders/services/order-dispatch.service.js';
import { notifyOwnerSafely } from '../../../core/notifications/firebase.service.js';
import { SellerReturn } from '../seller/models/sellerReturn.model.js';
import { RETURN_STATUSES } from '../utils/return.helpers.js';
import { getIO, rooms } from '../../../config/socket.js';
import { logger } from '../../../utils/logger.js';
import {
  loadReturnPickupContext,
  buildReturnDeliverySocketPayload,
} from '../utils/returnPickup.helpers.js';

/**
 * Re-offers an in-progress return pickup to the riders it was already offered to
 * (used when a return document is touched while a dispatch offer is still live).
 *
 * ponytail: no cash-collection-limit filtering here (Buddy's Food dispatch doesn't
 * have that feature) — upgrade if QC return pickups need cash-limit gating too.
 */
const ACTIVE_OFFER_ACTIONS = new Set(['offered', 'assigned']);

const getActiveOfferedPartnerIds = (offeredTo = []) =>
  (Array.isArray(offeredTo) ? offeredTo : [])
    .filter((entry) => ACTIVE_OFFER_ACTIONS.has(String(entry?.action || 'offered')))
    .map((entry) => String(entry?.partnerId || ''))
    .filter(Boolean);

const loadOnlinePartnersByIds = async (partnerIds = []) => {
  const uniqueIds = [...new Set(partnerIds.map((id) => String(id)).filter(Boolean))];
  if (!uniqueIds.length) return [];

  const allowedStatuses =
    process.env.NODE_ENV === 'production' ? ['approved'] : ['approved', 'pending'];
  const rows = await FoodDeliveryPartner.find({
    _id: { $in: uniqueIds },
    availabilityStatus: 'online',
    docsHold: { $ne: true },
    status: { $in: allowedStatuses },
  })
    .select('_id status')
    .lean();

  return rows.map((p) => ({ partnerId: p._id, distanceKm: null, status: p.status }));
};

// Own event, not 'new_order_available': rider apps that predate return pickups would open a
// return id as a Food order and fail on accept.
export const RETURN_PICKUP_EVENT = 'return_pickup_available';

const emitDispatchOffer = (io, roomName, payload) => {
  if (!io || !roomName) return;
  io.to(roomName).emit(RETURN_PICKUP_EVENT, payload);
};

export const renotifyExistingReturnPickupOffers = async (returnDoc, { context = null } = {}) => {
  const activeIds = getActiveOfferedPartnerIds(returnDoc?.dispatch?.offeredTo);
  if (!activeIds.length) {
    return { notifiedCount: 0, socketEmitCount: 0, partnerPoolCount: 0, partnerIds: [] };
  }

  const partners = await loadOnlinePartnersByIds(activeIds);
  if (!partners.length) {
    return { notifiedCount: 0, socketEmitCount: 0, partnerPoolCount: 0, partnerIds: activeIds };
  }

  const ctx = context || (await loadReturnPickupContext(returnDoc));
  const payload = await buildReturnDeliverySocketPayload(returnDoc, ctx);
  const io = getIO();
  let socketEmitCount = 0;

  for (const p of partners) {
    const roomName = rooms.delivery(p.partnerId);
    if (io) {
      emitDispatchOffer(io, roomName, { ...payload, pickupDistanceKm: p.distanceKm });
      socketEmitCount += 1;
    }
  }

  logger.info(
    `[QC ReturnDispatch] renotify returnId=${returnDoc?._id} activeOffers=${activeIds.length} partnerPool=${partners.length} socketEmitCount=${socketEmitCount}`,
  );

  return {
    notifiedCount: partners.length,
    socketEmitCount,
    partnerPoolCount: partners.length,
    renotifiedCount: partners.length,
    partnerIds: partners.map((p) => String(p.partnerId)),
  };
};

const DISPATCH_LOCK_TTL_MS = 2 * 60 * 1000;
const OPEN_DISPATCH = { $in: ['unassigned', 'assigned'] };

/**
 * Offers a return pickup to online riders near the customer (the pickup point).
 * Same shape as Food's tryAutoAssign result so the existing return audit code reads it.
 * Riders who rejected this return are not asked again.
 */
export const dispatchReturnPickup = async (returnId, { attempt = 1 } = {}) => {
  const staleLock = new Date(Date.now() - DISPATCH_LOCK_TTL_MS);
  const returnDoc = await SellerReturn.findOneAndUpdate(
    {
      _id: returnId,
      returnStatus: { $in: [RETURN_STATUSES.APPROVED, RETURN_STATUSES.PICKUP_ASSIGNED] },
      'dispatch.status': OPEN_DISPATCH,
      'dispatch.acceptedAt': null,
      $or: [{ 'dispatch.dispatchingAt': null }, { 'dispatch.dispatchingAt': { $lt: staleLock } }],
    },
    { $set: { 'dispatch.dispatchingAt': new Date() } },
    { new: true },
  );
  if (!returnDoc) return null;

  try {
    const context = await loadReturnPickupContext(returnDoc);
    const c = context?.customerCoords;
    const origin = c && Number.isFinite(c.lat) && Number.isFinite(c.lng)
      ? { location: { coordinates: [c.lng, c.lat] } }
      : null;
    const { partners = [] } = await listNearbyOnlineDeliveryPartners(origin, {
      maxKm: attempt >= 3 ? 25 : 15,
      limit: 10,
      service: 'quickCommerce',
    });

    const offers = returnDoc.dispatch.offeredTo || [];
    const rejected = new Set(
      offers.filter((o) => o?.action === 'rejected').map((o) => String(o.partnerId)),
    );
    const pool = partners.filter((p) => p?.partnerId && !rejected.has(String(p.partnerId)));
    if (!pool.length) {
      return {
        notifiedCount: 0,
        dispatchAudit: { reason: 'no_eligible_riders_nearby', partnerPoolCount: 0, eligibleCount: 0 },
      };
    }

    const now = new Date();
    const live = new Set(
      offers.filter((o) => ['offered', 'assigned'].includes(o?.action)).map((o) => String(o.partnerId)),
    );
    let persisted = 0;
    for (const p of pool) {
      if (live.has(String(p.partnerId))) continue;
      offers.push({ partnerId: p.partnerId, at: now, action: 'offered' });
      persisted += 1;
    }
    returnDoc.dispatch.offeredTo = offers;
    returnDoc.dispatch.status = 'assigned';
    returnDoc.dispatch.assignedAt = now;
    if (returnDoc.returnStatus === RETURN_STATUSES.APPROVED) {
      returnDoc.returnStatus = RETURN_STATUSES.PICKUP_ASSIGNED;
    }
    returnDoc.markModified('dispatch');
    await returnDoc.save();

    const payload = await buildReturnDeliverySocketPayload(returnDoc, context);
    const io = getIO();
    for (const p of pool) {
      emitDispatchOffer(io, rooms.delivery(p.partnerId), { ...payload, pickupDistanceKm: p.distanceKm ?? null });
      // A push only for a fresh offer; riders already offered see it again in their list.
      if (live.has(String(p.partnerId))) continue;
      void notifyOwnerSafely(
        { ownerType: 'DELIVERY_PARTNER', ownerId: p.partnerId },
        {
          title: 'Return pickup nearby',
          body: `Pick up a return for order #${returnDoc.orderId} and drop it at the shop.`,
          // Strings only (FCM data): what the rider's over-other-apps card shows.
          data: {
            type: 'return_pickup',
            returnId: String(returnDoc._id),
            orderId: String(returnDoc.orderId || ''),
            pickupAddress: String(payload?.pickupPoints?.[0]?.address || ''),
            dropName: String(payload?.dropPoint?.sourceName || ''),
            dropAddress: String(payload?.dropPoint?.address || ''),
            riderEarning: String(payload?.riderEarning ?? payload?.earnings ?? ''),
          },
        },
      );
    }

    logger.info(`[QC ReturnDispatch] returnId=${returnDoc._id} attempt=${attempt} offered=${pool.length} new=${persisted}`);
    return {
      notifiedCount: pool.length,
      dispatchAudit: {
        reason: 'riders_notified',
        eligibleCount: pool.length,
        partnerPoolCount: partners.length,
        notifiedCount: pool.length,
        persistedOfferCount: persisted,
        socketEmitCount: io ? pool.length : 0,
      },
    };
  } finally {
    await SellerReturn.updateOne({ _id: returnDoc._id }, { $set: { 'dispatch.dispatchingAt': null } });
  }
};

/**
 * Watchdog: a return pickup nobody accepted is offered again every 2 minutes (riders who
 * came online since, plus a wider radius after a few rounds).
 * ponytail: no give-up limit; the seller/admin cancels or force-refunds a hopeless one.
 */
export const recoverStuckReturnPickups = async () => {
  const before = new Date(Date.now() - 2 * 60 * 1000);
  const stuck = await SellerReturn.find({
    returnStatus: RETURN_STATUSES.PICKUP_ASSIGNED,
    'dispatch.status': OPEN_DISPATCH,
    'dispatch.acceptedAt': null,
    $or: [{ 'dispatch.assignedAt': null }, { 'dispatch.assignedAt': { $lt: before } }],
  })
    .select('_id')
    .limit(20)
    .lean();
  for (const r of stuck) {
    await dispatchReturnPickup(String(r._id), { attempt: 3 }).catch((err) =>
      logger.warn(`[QC ReturnDispatch] watchdog ${r._id}: ${err?.message || err}`),
    );
  }
};
