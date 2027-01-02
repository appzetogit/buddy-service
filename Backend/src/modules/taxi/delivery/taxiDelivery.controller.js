/**
 * Rider-facing taxi endpoints.
 *
 * Same rider account and app as Food / Quick Commerce: a delivery partner who has switched on
 * "Taxi" in the jobs they want is offered rides, takes them through the same steps as any other
 * job (go to pickup -> collect -> go to drop -> hand over) and sees the money in the same wallet.
 * The ride rules themselves (claiming a ride, the state machine, commission) are the taxi
 * services; these handlers only speak the delivery app's language.
 */
import { assertNotLocked, recordFailure, clearFailures } from '../../../utils/attemptLimiter.js';
import mongoose from 'mongoose';
import { getRiderActiveLoadMap } from '../../food/orders/services/rider-capacity.service.js';
import { eligiblePartnerIds, gigPartnerIdsForTime, GIG_BLOCKED_MESSAGE, GIG_SCHEDULED_MESSAGE, recordGigEarning } from '../../common/gigs/gig.service.js';
import { ApiError } from '../../../utils/ApiError.js';
import { sendResponse, sendError } from '../../../utils/response.js';
import { logger } from '../../../utils/logger.js';
import { RIDE_LIVE_STATUS, RIDE_STATUS } from '../constants/index.js';
import { Ride } from '../user/models/Ride.js';
import { Driver } from '../driver/models/Driver.js';
import { resolvePartnerFromAccountId } from '../shared/partner.js';
import {
  SCHEDULED_RIDE_ACTIVE_LEAD_MS,
  acceptRideAssignment,
  driverVehicleMatchesRide,
  getRideDetails,
  isRideScheduledForFuture,
  getRideRoom,
  saveParcelProof,
  serializeRideRealtime,
  submitRideBid,
  syncDeliveryWithRide,
  updateRideDriverLocation,
  updateRideLifecycle,
} from '../services/rideService.js';
import {
  cancelRideAsNoShow,
  cancelScheduledRideByDriver,
  getSocketServer,
  markDriverRejectedFromDispatch,
  notifyRideAccepted,
  notifyRideBidUpdated,
  emitRideStateToRoom,
  settleRideAfterPayment,
} from '../services/dispatchService.js';
import { mirrorRideDriverLocation, mirrorRideRealtimeState } from '../services/rideRealtimeSyncService.js';
import { resolveTransportDispatchConfig } from '../services/transportSettingsService.js';
import { SOCKET_EVENTS } from '../socket/events.js';
import { buildRideJob } from './rideJob.js';
import { notifyOwnerSafely } from '../../../core/notifications/firebase.service.js';
import { hasCod, isEarningOnHold, rideAmountDue } from '../services/codAdvance.js';
import {
  getDriverSelfieCheckStatus,
  assertDriverSelfieNotRequired,
  recordDriverOrderCompletion,
} from '../../../core/identity/driverSelfieCheck.service.js';
import {
  createPaymentLink,
  fetchRazorpayPaymentLink,
  isRazorpayConfigured,
} from '../../food/orders/helpers/razorpay.helper.js';

/** Statuses a rider still has work to do on. */
const ACTIVE_RIDE_STATUSES = [RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONGOING];

const resolveRider = async (req) => {
  const partner = await resolvePartnerFromAccountId(req.user?.userId);
  return partner ? String(partner._id) : null;
};

const riderPositionOf = async (partnerId) => {
  const doc = await Driver.findById(partnerId).select('lastLocation currentLocation lastLat lastLng').lean();
  const c = doc?.lastLocation?.coordinates || doc?.currentLocation?.coordinates;
  if (Array.isArray(c) && c.length === 2) return { lat: Number(c[1]), lng: Number(c[0]) };
  if (Number.isFinite(Number(doc?.lastLat)) && Number.isFinite(Number(doc?.lastLng))) {
    return { lat: Number(doc.lastLat), lng: Number(doc.lastLng) };
  }
  return null;
};

const populateForJob = (query) => query.populate('userId', 'name phone profileImage');

const loadOwnedRide = async (rideId, partnerId) => {
  if (!mongoose.Types.ObjectId.isValid(String(rideId))) throw new ApiError(404, 'Ride not found');
  const ride = await populateForJob(Ride.findOne({ _id: rideId, driverId: partnerId }));
  if (!ride) throw new ApiError(404, 'Assigned ride not found');
  return ride;
};

/** Pushes the new ride state to everyone watching it (the passenger's app, admin, the rider). */
const broadcastRideProgress = async (rideId) => {
  try {
    const io = getSocketServer();
    if (!io) return;
    const ride = await getRideDetails(rideId);
    const room = getRideRoom(ride._id);
    io.to(room).emit(SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
      rideId: String(ride._id),
      status: ride.status,
      liveStatus: ride.liveStatus,
      acceptedAt: ride.acceptedAt,
      arrivedAt: ride.arrivedAt,
      startedAt: ride.startedAt,
      completedAt: ride.completedAt,
    });
    const state = emitRideStateToRoom(io, ride, SOCKET_EVENTS.RIDE_STATE);
    mirrorRideRealtimeState(state).catch(() => {});
  } catch (error) {
    logger.warn(`[TaxiDelivery] progress broadcast failed for ${rideId}: ${error.message}`);
  }
};

/** Phone push to the customer that the rider reached a pickup (fire and forget). */
const notifyCustomerArrived = (ride, where, address = '') => {
  const userId = ride?.userId?._id || ride?.userId;
  if (!userId) return;
  void notifyOwnerSafely(
    { ownerType: 'USER', ownerId: String(userId) },
    {
      title: `Rider reached ${where}`,
      body: `Your rider has reached ${address || where}. Please keep the parcel ready.`,
      data: { type: 'ride_pickup_arrived', rideId: String(ride._id) },
    },
  ).catch(() => {});
};

const fail = (res, error, fallback) => {
  // ApiError, or a typed auth error (e.g. ForbiddenError SELFIE_REQUIRED) carrying its own status.
  const known = error instanceof ApiError || Number.isInteger(error?.statusCode);
  const status = error instanceof ApiError ? error.statusCode || error.status || 400 : known ? error.statusCode : 500;
  if (!known) logger.error(`[TaxiDelivery] ${fallback}: ${error.message}`);
  return sendError(res, status, known ? error.message : fallback, typeof error?.code === 'string' ? error.code : undefined);
};

/** Offers currently on this rider's screen. */
export const listAvailableRides = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');

    const partner = await Driver.findById(partnerId).select('deliveryServices isOnRide availabilityStatus').lean();
    if (!partner || partner.isOnRide || !(partner.deliveryServices || []).includes('taxi')) {
      return sendResponse(res, 200, 'Available rides', { orders: [] });
    }

    const selfieCheck = await getDriverSelfieCheckStatus(partnerId);
    if (selfieCheck.required) {
      return sendResponse(res, 200, 'Available rides', {
        orders: [],
        selfieRequired: true,
        selfieCheck,
      });
    }

    const [regular, bidding] = await Promise.all([
      resolveTransportDispatchConfig(),
      resolveTransportDispatchConfig({ bidding: true }),
    ]);
    const freshest = new Date(Date.now() - Math.max(regular.maxSearchSeconds, bidding.maxSearchSeconds) * 1000);

    const rides = await Ride.find({
      status: RIDE_STATUS.SEARCHING,
      driverId: null,
      'dispatchTracking.notifiedDriverIds': partnerId,
      'dispatchTracking.rejectedDriverIds': { $ne: partnerId },
      'dispatchTracking.lastDispatchAttemptAt': { $gte: freshest },
    })
      .sort({ 'dispatchTracking.lastDispatchAttemptAt': -1 })
      .limit(5)
      .populate('userId', 'name phone profileImage');

    const position = await riderPositionOf(partnerId);
    const orders = [];
    for (const ride of rides) {
      const config = ride.pricingNegotiationMode === 'driver_bid' ? bidding : regular;
      const lastAt = ride.dispatchTracking?.lastDispatchAttemptAt
        ? new Date(ride.dispatchTracking.lastDispatchAttemptAt).getTime()
        : Date.now();
      const elapsed = Math.max(0, Math.round((Date.now() - lastAt) / 1000));
      const expiresInSeconds = Math.max(1, config.retryWindowSeconds - elapsed);
      const job = await buildRideJob(ride, { riderPosition: position, partnerId });
      orders.push({ ...job, expiresInSeconds, requestExpiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString() });
    }

    return sendResponse(res, 200, 'Available rides', { orders });
  } catch (error) {
    return fail(res, error, 'Failed to load ride offers');
  }
};

/** The rider's in-flight rides. */
export const listCurrentRides = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');

    const rides = await populateForJob(
      Ride.find({ driverId: partnerId, status: { $in: ACTIVE_RIDE_STATUSES } }).sort({ acceptedAt: -1 }),
    );
    // A ride booked ahead is the rider's live trip only from the active lead before pickup; earlier it
    // waits in their Scheduled rides list.
    const activeFrom = new Date(Date.now() + SCHEDULED_RIDE_ACTIVE_LEAD_MS);
    const live = rides.filter((ride) => !isRideScheduledForFuture(ride, activeFrom));
    const position = await riderPositionOf(partnerId);
    const orders = await Promise.all(live.map((ride) => buildRideJob(ride, { riderPosition: position, partnerId })));
    return sendResponse(res, 200, 'Current rides', { orders });
  } catch (error) {
    return fail(res, error, 'Failed to load current rides');
  }
};

/** Rides within this distance of the rider's last position are offered in Scheduled rides. */
const SCHEDULED_LIST_RADIUS_KM = 50;

/**
 * Rides booked for later that this rider can take in advance (and the ones they already took),
 * soonest first. Open ones are rides still searching for a driver, for this rider's vehicle class,
 * near them, that they have not given back.
 */
export const listScheduledRides = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');

    const partner = await Driver.findById(partnerId).select('deliveryServices vehicleType taxiVehicleType taxiServiceCategories').lean();
    if (!partner || !(partner.deliveryServices || []).includes('taxi')) {
      return sendResponse(res, 200, 'Scheduled rides', { orders: [], results: [], totalCount: 0 });
    }

    const position = await riderPositionOf(partnerId);
    const from = new Date();
    const open = {
      scheduledAt: { $gte: from },
      status: RIDE_STATUS.SEARCHING,
      liveStatus: RIDE_LIVE_STATUS.SEARCHING,
      driverId: null,
      bookingSource: { $ne: 'website' },
      'dispatchTracking.rejectedDriverIds': { $ne: partnerId },
      ...(position
        ? { pickupLocation: { $geoWithin: { $centerSphere: [[position.lng, position.lat], SCHEDULED_LIST_RADIUS_KM / 6378.1] } } }
        : {}),
    };
    const mine = {
      scheduledAt: { $gte: from },
      driverId: partnerId,
      status: RIDE_STATUS.ACCEPTED,
      liveStatus: { $in: [RIDE_LIVE_STATUS.ACCEPTED, RIDE_LIVE_STATUS.ARRIVING] },
    };

    const rides = await populateForJob(Ride.find({ $or: [open, mine] }).sort({ scheduledAt: 1 }).limit(200));
    const visible = [];
    for (const ride of rides) {
      const isMine = ride.driverId && String(ride.driverId) === String(partnerId);
      // Gigs: an open scheduled ride is shown only to riders who booked the slot covering its pickup time.
      if (!isMine) {
        const gigRiders = await gigPartnerIdsForTime('taxi', ride.scheduledAt).catch(() => null);
        if (gigRiders && !gigRiders.has(String(partnerId))) continue;
      }
      if (isMine || (await driverVehicleMatchesRide(ride, partner))) visible.push(ride);
    }

    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const page = Math.max(Number(req.query.page) || 1, 1);
    const pageRides = visible.slice((page - 1) * limit, page * limit);
    const orders = await Promise.all(pageRides.map((ride) => buildRideJob(ride, { riderPosition: position, partnerId })));
    return sendResponse(res, 200, 'Scheduled rides', {
      orders,
      results: orders,
      totalCount: visible.length,
      pagination: { page, limit, total: visible.length, totalPages: Math.max(1, Math.ceil(visible.length / limit)) },
    });
  } catch (error) {
    return fail(res, error, 'Failed to load scheduled rides');
  }
};

/**
 * Gives a ride the rider took in advance back: the passenger keeps the booking (told "finding you
 * another driver"), the ride goes to other riders, and the giving-back rider is charged the driver
 * cancellation fee.
 */
export const giveBackRideController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    if (!mongoose.Types.ObjectId.isValid(String(req.params.rideId))) throw new ApiError(404, 'Ride not found');

    let ride;
    try {
      ride = await cancelScheduledRideByDriver({ rideId: req.params.rideId, driverId: partnerId, reason: req.body?.reason });
    } catch (error) {
      // The service throws plain Errors for "not upcoming" / "already completed".
      throw error instanceof ApiError ? error : new ApiError(400, error.message || 'Could not give this ride back');
    }
    if (!ride) throw new ApiError(404, 'Scheduled ride not found for this driver');
    return sendResponse(res, 200, 'Scheduled ride given back - it goes to other drivers', {
      rideId: String(ride._id),
      status: ride.status,
      liveStatus: ride.liveStatus,
    });
  } catch (error) {
    return fail(res, error, 'Failed to give the ride back');
  }
};

/** Outstation: the customer did not come to the pickup. Cancels the ride; the advance, less commission, is the driver's. */
export const customerNoShowController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    if (!mongoose.Types.ObjectId.isValid(String(req.params.rideId))) throw new ApiError(404, 'Ride not found');
    const { ride, compensation } = await cancelRideAsNoShow({ rideId: req.params.rideId, driverId: partnerId });
    return sendResponse(res, 200, `Ride cancelled. Rs ${compensation} is added to your wallet.`, {
      rideId: String(ride._id),
      status: ride.status,
      compensation,
    });
  } catch (error) {
    return fail(res, error, 'Failed to cancel the ride');
  }
};

export const getRideJob = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    const ride = await loadOwnedRide(req.params.rideId, partnerId);
    return sendResponse(res, 200, 'Ride', { order: await buildRideJob(ride, { partnerId, riderPosition: await riderPositionOf(partnerId) }) });
  } catch (error) {
    return fail(res, error, 'Failed to load ride');
  }
};

export const acceptRideController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    await assertDriverSelfieNotRequired(partnerId);

    // Gig riders only work inside their booked hours (fails open on error).
    // A scheduled ride is judged at its pickup time (only riders who booked that gig slot).
    const gigRide = await Ride.findById(req.params.rideId).select('scheduledAt').lean().catch(() => null);
    const gigAt = gigRide?.scheduledAt || null;
    const gigOk = await eligiblePartnerIds([partnerId], 'taxi', new Date(), gigAt).then((ids) => ids.has(String(partnerId))).catch(() => true);
    if (!gigOk) return sendError(res, 409, gigAt ? GIG_SCHEDULED_MESSAGE : GIG_BLOCKED_MESSAGE);

    // A rider already carrying Food / Quick Commerce orders is not free for a passenger.
    const load = await getRiderActiveLoadMap([partnerId]).catch(() => new Map());
    if ((load.get(partnerId) || 0) > 0) {
      return sendError(res, 409, 'Finish your current orders before taking a ride');
    }

    // Ride rules (one winner per ride, one ride per rider, vehicle class, opted-in) live in the service.
    const accepted = await acceptRideAssignment({ rideId: req.params.rideId, driverId: partnerId });

    // Put the rider's own sockets in the ride room, then tell the passenger and the other riders.
    const io = getSocketServer();
    io?.in(`taxi:driver:${partnerId}`).socketsJoin(getRideRoom(accepted._id));
    await notifyRideAccepted(accepted);

    const ride = await loadOwnedRide(accepted._id, partnerId);
    const order = await buildRideJob(ride, { partnerId, riderPosition: await riderPositionOf(partnerId) });
    return sendResponse(res, 200, 'Ride accepted', { order });
  } catch (error) {
    return fail(res, error, 'Failed to accept ride');
  }
};

export const rejectRideController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    await markDriverRejectedFromDispatch(req.params.rideId, partnerId);
    const { recordGigReject } = await import('../../common/gigs/gigOffer.service.js');
    void recordGigReject(partnerId, req.params.rideId);
    return sendResponse(res, 200, 'Ride declined', { rideId: String(req.params.rideId) });
  } catch (error) {
    return fail(res, error, 'Failed to decline ride');
  }
};

export const submitBidController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    await assertDriverSelfieNotRequired(partnerId);

    const rideId = req.params.rideId || req.body.rideId;
    const bidAmount = req.body.bidAmount ?? req.body.bidFare ?? req.body.amount;

    if (!rideId) return sendError(res, 400, 'rideId is required');
    if (bidAmount === undefined || bidAmount === null) return sendError(res, 400, 'bidAmount is required');

    const result = await submitRideBid({ rideId, driverId: partnerId, bidFare: Number(bidAmount) });
    await notifyRideBidUpdated({ ride: result.ride, bid: result.bid }).catch(() => {});

    return sendResponse(res, 200, 'Bid submitted successfully', result);
  } catch (error) {
    return fail(res, error, 'Failed to submit bid');
  }
};

const transition = (nextStatus, message, { requireOtp = false } = {}) => async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');

    const current = await loadOwnedRide(req.params.rideId, partnerId);

    if (requireOtp && current.otp) {
      const given = String(req.body?.otp ?? '').trim();
      const otpKey = `ride-otp:${current._id}`;
      try {
        assertNotLocked(otpKey);
      } catch (lockErr) {
        return sendError(res, 429, lockErr.message);
      }
      if (!given) return sendError(res, 400, 'Ask the passenger for the ride code');
      if (given !== String(current.otp)) {
        recordFailure(otpKey);
        return sendError(res, 400, 'That ride code is not correct');
      }
      clearFailures(otpKey);
    }

    await updateRideLifecycle({
      rideId: current._id,
      driverId: partnerId,
      nextStatus,
      paymentMethod: req.body?.paymentMethod,
      collectedVia: req.body?.collectedVia,
    });
    // Older rider apps have no "cash collected" step: completing a cash trip
    // with cash in hand records it.
    if (nextStatus === RIDE_LIVE_STATUS.COMPLETED && String(req.body?.paymentMethod || '') === 'cash') {
      await Ride.updateOne({ _id: current._id, cashCollectedAt: null }, { $set: { cashCollectedAt: new Date() } });
    }
    await broadcastRideProgress(current._id);
    if (nextStatus === RIDE_LIVE_STATUS.ARRIVING && current.liveStatus !== RIDE_LIVE_STATUS.ARRIVING) {
      if (current.serviceType === 'intercity' && hasCod(current)) {
        void notifyOwnerSafely({ ownerType: 'USER', ownerId: String(current.userId?._id || current.userId) }, {
          title: 'Your driver is at the pickup',
          body: 'Please come within 30 minutes. After that the driver can cancel, and the advance is not refunded.',
          data: { type: 'ride_pickup_arrived', rideId: String(current._id) },
        }).catch(() => {});
      } else {
        notifyCustomerArrived(current, 'the pickup point');
      }
    }
    if (nextStatus === RIDE_LIVE_STATUS.COMPLETED) {
      void recordGigEarning({ partnerId, service: 'taxi', orderRef: String(current._id), at: current.scheduledAt || new Date() }); // gig extra, if booked
      void recordDriverOrderCompletion({ partnerId, service: 'taxi' });
    }

    const ride = await loadOwnedRide(current._id, partnerId);
    return sendResponse(res, 200, message, {
      order: await buildRideJob(ride, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
    });
  } catch (error) {
    return fail(res, error, 'Failed to update ride');
  }
};

/** Rider reached the passenger. */
export const reachedPickupController = transition(RIDE_LIVE_STATUS.ARRIVING, 'Arrived at pickup');
/** Passenger confirmed with the ride code; the trip begins. */
export const startRideController = transition(RIDE_LIVE_STATUS.STARTED, 'Ride started', { requireOtp: true });
/** Rider reached the destination. */
export const reachedDropController = transition(RIDE_LIVE_STATUS.ARRIVED, 'Reached destination');
/** Fare collected (or already paid online); the ride is settled. */
export const completeRideController = transition(RIDE_LIVE_STATUS.COMPLETED, 'Ride completed');

/**
 * The driver marks the fare as received in cash (sender at pickup, or receiver at drop). Idempotent.
 * Also for an online trip the customer has not paid, before or after completing it: it becomes a cash trip.
 */
export const cashCollectedController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    const ride = await loadOwnedRide(req.params.rideId, partnerId);
    if ([RIDE_STATUS.CANCELLED].includes(ride.status)) throw new ApiError(400, 'This trip was cancelled');
    if (ride.driverPaymentCollection?.paidAt || PAID_LINK_STATUSES.has(String(ride.driverPaymentCollection?.status || ''))) {
      throw new ApiError(409, 'This trip is already paid online - no cash to collect');
    }
    // The driver's own UPI is not allowed: the fare is cash or the company Razorpay QR.
    if (String(req.body?.collectedVia || '').trim().toLowerCase() === 'upi') {
      throw new ApiError(400, "Own UPI is not allowed. Take cash, or show the company QR (Razorpay QR / Link).");
    }
    const tender = 'cash';
    const update = { collectedVia: tender, paymentMethod: 'cash' };
    if (!ride.cashCollectedAt) {
      update.cashCollectedAt = new Date();
    }
    // Conditional: the customer may be paying online at this very moment.
    const marked = await Ride.updateOne(
      { _id: ride._id, 'driverPaymentCollection.status': { $nin: [...PAID_LINK_STATUSES] } },
      { $set: update },
    );
    if (!marked.matchedCount) throw new ApiError(409, 'This trip is already paid online - no cash to collect');
    await settleRideAfterPayment(ride._id);
    await broadcastRideProgress(req.params.rideId);
    const fresh = await loadOwnedRide(req.params.rideId, partnerId);
    return sendResponse(res, 200, 'Cash marked as collected', {
      order: await buildRideJob(fresh, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
    });
  } catch (error) {
    return fail(res, error, 'Failed to mark payment as collected');
  }
};

const PAID_LINK_STATUSES = new Set(['paid', 'captured', 'completed']);

const finalizePaidPaymentLinkOnRide = async (ride, paymentLinkObj, amountDue) => {
  const linkId = String(paymentLinkObj?.id || ride?.driverPaymentCollection?.providerId || '').trim();
  const firstPayment = Array.isArray(paymentLinkObj?.payments) ? paymentLinkObj.payments[0] : null;
  const paymentId = String(firstPayment?.payment_id || paymentLinkObj?.payment_id || linkId).trim();
  const now = new Date();

  const updated = await Ride.findOneAndUpdate(
    {
      _id: ride._id,
      'driverPaymentCollection.status': { $nin: [...PAID_LINK_STATUSES] },
    },
    {
      $set: {
        paymentMethod: 'online',
        collectedVia: 'online',
        'driverPaymentCollection.provider': 'razorpay',
        'driverPaymentCollection.providerId': linkId,
        'driverPaymentCollection.providerOrderId': linkId,
        'driverPaymentCollection.providerPaymentId': paymentId,
        'driverPaymentCollection.source': 'driver_payment_link',
        'driverPaymentCollection.status': 'paid',
        'driverPaymentCollection.amount': amountDue,
        'driverPaymentCollection.currency': 'INR',
        'driverPaymentCollection.onlineAmount': amountDue,
        'driverPaymentCollection.paidAt': now,
        'driverPaymentCollection.updatedAt': now,
      },
    },
    { new: true },
  );

  if (updated) {
    await settleRideAfterPayment(ride._id);
    await broadcastRideProgress(ride._id);
  }
  return updated;
};

/** Webhook payment_link.paid: true when the link belongs to a ride (now marked paid), false when it is not ours. */
export const settleRidePaymentLink = async (paymentLink, paymentId) => {
  const ride = await Ride.findOne({ 'driverPaymentCollection.providerId': String(paymentLink.id) });
  if (!ride) return false;
  await finalizePaidPaymentLinkOnRide(ride, { id: paymentLink.id, payment_id: paymentId }, Number(ride.driverPaymentCollection.amount || 0));
  return true;
};

/**
 * Option 2 (Company Razorpay): Driver generates a Razorpay Payment Link / QR for a COD/cash
 * ride or parcel so either the Sender (at pickup) or Receiver (at drop) can pay online
 * without needing app login.
 */
export const createRidePaymentLinkController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    if (!isRazorpayConfigured()) throw new ApiError(503, 'Online payment is not configured');

    const ride = await loadOwnedRide(req.params.rideId, partnerId);
    // A completed trip still waiting for its online payment may be collected by QR.
    if ([RIDE_STATUS.CANCELLED, RIDE_STATUS.COMPLETED].includes(ride.status) && !isEarningOnHold(ride)) {
      throw new ApiError(409, 'Cannot create payment link for a closed trip');
    }
    if (PAID_LINK_STATUSES.has(String(ride.driverPaymentCollection?.status || '').toLowerCase())) {
      return sendResponse(res, 200, 'Fare is already paid online', {
        paid: true,
        status: 'paid',
        paymentLinkId: ride.driverPaymentCollection?.providerId || '',
        shortUrl: ride.driverPaymentCollection?.linkUrl || '',
        amount: Number(ride.driverPaymentCollection?.amount || 0),
        currency: 'INR',
        order: await buildRideJob(ride, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
      });
    }

    const amountDue = rideAmountDue(ride);
    if (!Number.isFinite(amountDue) || amountDue <= 0) {
      throw new ApiError(400, 'No remaining amount to collect for this trip');
    }

    const isParcel = String(ride.serviceType || '').toLowerCase() === 'parcel';
    const requestedPayer = String(req.body?.payerRole || '').trim().toLowerCase();
    const payerRole = ['sender', 'receiver'].includes(requestedPayer)
      ? requestedPayer
      : (isParcel ? (ride.parcel?.cashPayer || 'sender') : 'sender');

    // Reuse an active unpaid link for the same amount so repeated taps do not spam Razorpay.
    const existingLinkId = String(ride.driverPaymentCollection?.providerId || '').trim();
    const existingUrl = String(ride.driverPaymentCollection?.linkUrl || '').trim();
    if (
      existingLinkId
      && existingUrl
      && Number(ride.driverPaymentCollection?.amount || 0) === amountDue
      && ['issued', 'created', 'active'].includes(String(ride.driverPaymentCollection?.status || '').toLowerCase())
    ) {
      const existingPl = await fetchRazorpayPaymentLink(existingLinkId).catch(() => null);
      if (existingPl?.status === 'paid') {
        await finalizePaidPaymentLinkOnRide(ride, existingPl, amountDue);
        const fresh = await loadOwnedRide(ride._id, partnerId);
        return sendResponse(res, 200, 'Payment already completed online', {
          paid: true,
          status: 'paid',
          paymentLinkId: existingLinkId,
          shortUrl: existingUrl,
          amount: amountDue,
          currency: 'INR',
          payerRole,
          order: await buildRideJob(fresh, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
        });
      }
      if (existingPl && ['created', 'issued'].includes(String(existingPl.status || '').toLowerCase())) {
        return sendResponse(res, 200, 'Payment link ready', {
          paid: false,
          status: existingPl.status,
          paymentLinkId: existingLinkId,
          shortUrl: existingPl.short_url || existingUrl,
          amount: amountDue,
          currency: 'INR',
          payerRole,
          order: await buildRideJob(ride, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
        });
      }
    }

    const customerName = isParcel
      ? (payerRole === 'receiver' ? (ride.parcel?.receiverName || 'Receiver') : (ride.parcel?.senderName || ride.userId?.name || 'Sender'))
      : (ride.userId?.name || 'Passenger');
    const customerPhone = isParcel
      ? (payerRole === 'receiver' ? (ride.parcel?.receiverMobile || ride.userId?.phone) : (ride.parcel?.senderMobile || ride.userId?.phone))
      : ride.userId?.phone;
    const customerEmail = ride.userId?.email || 'customer@sooperbuddy.in';

    const link = await createPaymentLink({
      amountPaise: Math.round(amountDue * 100),
      currency: 'INR',
      description: `${isParcel ? 'Parcel Delivery' : 'Ride'} #${String(ride._id).slice(-6)}`,
      orderId: String(ride._id),
      customerName,
      customerEmail,
      customerPhone,
    });

    await Ride.updateOne(
      { _id: ride._id },
      {
        $set: {
          'driverPaymentCollection.provider': 'razorpay',
          'driverPaymentCollection.providerId': String(link.id),
          'driverPaymentCollection.providerOrderId': String(link.id),
          'driverPaymentCollection.linkUrl': String(link.short_url || ''),
          'driverPaymentCollection.source': 'driver_payment_link',
          'driverPaymentCollection.status': 'issued',
          'driverPaymentCollection.amount': amountDue,
          'driverPaymentCollection.currency': link.currency || 'INR',
          'driverPaymentCollection.updatedAt': new Date(),
        },
      },
    );

    await broadcastRideProgress(ride._id);
    const fresh = await loadOwnedRide(ride._id, partnerId);

    return sendResponse(res, 201, 'Payment link created', {
      paid: false,
      status: link.status || 'created',
      paymentLinkId: String(link.id),
      shortUrl: String(link.short_url || ''),
      amount: amountDue,
      currency: link.currency || 'INR',
      payerRole,
      order: await buildRideJob(fresh, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
    });
  } catch (error) {
    return fail(res, error, 'Failed to create payment link');
  }
};

/**
 * Verify Razorpay Payment Link status directly with Razorpay API.
 * Only marks the ride paid when Razorpay confirms `status === 'paid'`.
 */
export const verifyRidePaymentLinkController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');

    const ride = await loadOwnedRide(req.params.rideId, partnerId);
    if (PAID_LINK_STATUSES.has(String(ride.driverPaymentCollection?.status || '').toLowerCase())) {
      return sendResponse(res, 200, 'Payment verified', {
        paid: true,
        status: 'paid',
        paymentLinkId: ride.driverPaymentCollection?.providerId || '',
        shortUrl: ride.driverPaymentCollection?.linkUrl || '',
        amount: Number(ride.driverPaymentCollection?.amount || 0),
        currency: 'INR',
        order: await buildRideJob(ride, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
      });
    }

    const linkId = String(ride.driverPaymentCollection?.providerId || '').trim();
    if (!linkId) {
      throw new ApiError(400, 'No payment link has been generated for this trip');
    }

    const pl = await fetchRazorpayPaymentLink(linkId);
    const amountDue = Number(ride.driverPaymentCollection?.amount || rideAmountDue(ride) || 0);
    const isPaid = String(pl?.status || '').toLowerCase() === 'paid';

    if (isPaid) {
      await finalizePaidPaymentLinkOnRide(ride, pl, amountDue);
    }

    const fresh = await loadOwnedRide(ride._id, partnerId);
    return sendResponse(res, 200, isPaid ? 'Payment verified' : 'Payment is still pending', {
      paid: isPaid,
      status: String(pl?.status || ride.driverPaymentCollection?.status || 'issued'),
      paymentLinkId: linkId,
      shortUrl: String(pl?.short_url || ride.driverPaymentCollection?.linkUrl || ''),
      amount: amountDue,
      currency: 'INR',
      order: await buildRideJob(fresh, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
    });
  } catch (error) {
    return fail(res, error, 'Failed to check payment link status');
  }
};

/** Parcel trips: the photo of the parcel at pickup / handover (required before start / complete). */
export const parcelProofController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    await saveParcelProof({
      rideId: req.params.rideId,
      driverId: partnerId,
      stage: req.body?.stage,
      imageUrl: req.body?.imageUrl || req.body?.url,
      stopIndex: req.body?.stopIndex,
    });
    await broadcastRideProgress(req.params.rideId);
    const ride = await loadOwnedRide(req.params.rideId, partnerId);
    return sendResponse(res, 200, 'Parcel photo saved', {
      order: await buildRideJob(ride, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
    });
  } catch (error) {
    return fail(res, error, 'Failed to save parcel photo');
  }
};

/** Multi-pickup parcels: driver arrived at any pending pickup stop (flexible order). */
export const arrivePickupStopController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');

    const stopIndex = Number(req.params.stopIndex);
    if (!Number.isInteger(stopIndex) || stopIndex < 0 || stopIndex > 2) {
      throw new ApiError(400, 'Invalid pickup stop index');
    }

    const ride = await loadOwnedRide(req.params.rideId, partnerId);
    if (String(ride.serviceType || '') !== 'parcel') {
      throw new ApiError(400, 'Multi-pickup stops apply only to parcel deliveries');
    }
    if ([RIDE_STATUS.CANCELLED, RIDE_STATUS.COMPLETED].includes(ride.status)) {
      throw new ApiError(400, 'This delivery is no longer active');
    }
    const stops = Array.isArray(ride.parcel?.pickupStops) ? ride.parcel.pickupStops : [];
    const targetIdx = stops.findIndex((s) => Number(s.stopIndex) === stopIndex);
    if (targetIdx === -1) {
      throw new ApiError(404, 'Pickup stop not found');
    }

    const target = stops[targetIdx];
    if (target.status === 'picked_up') {
      return sendResponse(res, 200, 'Pickup stop already completed', {
        order: await buildRideJob(ride, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
      });
    }

    const now = new Date();
    const update = {
      [`parcel.pickupStops.${targetIdx}.status`]: 'arrived',
      [`parcel.pickupStops.${targetIdx}.arrivedAt`]: target.arrivedAt || now,
    };
    if (ride.liveStatus === RIDE_LIVE_STATUS.ACCEPTED) {
      update.liveStatus = RIDE_LIVE_STATUS.ARRIVING;
      update.arrivedAt = ride.arrivedAt || now;
    }

    await Ride.updateOne({ _id: ride._id, driverId: partnerId }, { $set: update });
    const fresh = await loadOwnedRide(ride._id, partnerId);
    await syncDeliveryWithRide(fresh);
    await broadcastRideProgress(ride._id);
    if (target.status === 'pending') {
      notifyCustomerArrived(ride, `Pickup ${stopIndex + 1}`, target.address);
    }
    return sendResponse(res, 200, `Arrived at Pickup #${stopIndex + 1}`, {
      order: await buildRideJob(fresh, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
    });
  } catch (error) {
    return fail(res, error, 'Failed to mark arrival at pickup stop');
  }
};

/** Multi-pickup parcels: verify per-stop OTP + require per-stop photo; starts drop leg once all pickups complete. */
export const verifyPickupStopController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');

    const stopIndex = Number(req.params.stopIndex);
    if (!Number.isInteger(stopIndex) || stopIndex < 0 || stopIndex > 2) {
      throw new ApiError(400, 'Invalid pickup stop index');
    }

    const ride = await loadOwnedRide(req.params.rideId, partnerId);
    if (String(ride.serviceType || '') !== 'parcel') {
      throw new ApiError(400, 'Multi-pickup stops apply only to parcel deliveries');
    }
    if ([RIDE_STATUS.CANCELLED, RIDE_STATUS.COMPLETED].includes(ride.status)) {
      throw new ApiError(400, 'This delivery is no longer active');
    }
    const stops = Array.isArray(ride.parcel?.pickupStops) ? ride.parcel.pickupStops : [];
    const targetIdx = stops.findIndex((s) => Number(s.stopIndex) === stopIndex);
    if (targetIdx === -1) {
      throw new ApiError(404, 'Pickup stop not found');
    }

    const target = stops[targetIdx];
    if (target.status === 'picked_up') {
      return sendResponse(res, 200, 'Pickup stop already verified', {
        order: await buildRideJob(ride, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
      });
    }

    if (!String(target?.pickupProof?.url || '').trim()) {
      throw new ApiError(400, `Upload a parcel photo for Pickup #${stopIndex + 1} first`);
    }

    const givenOtp = String(req.body?.otp || '').trim();
    if (!givenOtp || givenOtp !== String(target.otp || '')) {
      throw new ApiError(400, `OTP for Pickup #${stopIndex + 1} is not correct`);
    }

    const now = new Date();
    const update = {
      [`parcel.pickupStops.${targetIdx}.status`]: 'picked_up',
      [`parcel.pickupStops.${targetIdx}.otpVerifiedAt`]: now,
      [`parcel.pickupStops.${targetIdx}.pickedUpAt`]: now,
    };
    if (ride.liveStatus === RIDE_LIVE_STATUS.ACCEPTED) {
      update.liveStatus = RIDE_LIVE_STATUS.ARRIVING;
      update.arrivedAt = ride.arrivedAt || now;
    }
    await Ride.updateOne({ _id: ride._id, driverId: partnerId }, { $set: update });

    // Start the drop leg once no stop is left un-picked. Checked in the database in one step,
    // so two stops verified at the same moment cannot both miss it.
    const started = await Ride.updateOne(
      {
        _id: ride._id,
        driverId: partnerId,
        status: { $nin: [RIDE_STATUS.CANCELLED, RIDE_STATUS.COMPLETED] },
        liveStatus: { $ne: RIDE_LIVE_STATUS.STARTED },
        'parcel.pickupStops': { $not: { $elemMatch: { status: { $ne: 'picked_up' } } } },
      },
      { $set: { liveStatus: RIDE_LIVE_STATUS.STARTED, status: RIDE_STATUS.ONGOING, startedAt: ride.startedAt || now } },
    );
    const fresh = await loadOwnedRide(ride._id, partnerId);
    const allOthersDone = started.modifiedCount > 0
      || (fresh.parcel?.pickupStops || []).every((s) => s.status === 'picked_up');
    await syncDeliveryWithRide(fresh);
    await broadcastRideProgress(ride._id);

    return sendResponse(
      res,
      200,
      allOthersDone ? 'All pickups verified — heading to drop' : `Pickup #${stopIndex + 1} verified`,
      {
        allPickupsCompleted: allOthersDone,
        order: await buildRideJob(fresh, { partnerId, riderPosition: await riderPositionOf(partnerId) }),
      },
    );
  } catch (error) {
    return fail(res, error, 'Failed to verify pickup stop');
  }
};

/** Live position while on a ride - the passenger's map follows this. */
export const updateRideLocationController = async (req, res) => {
  try {
    const partnerId = await resolveRider(req);
    if (!partnerId) return sendError(res, 403, 'Delivery partner profile not found');
    const { lat, lng, heading, speed } = req.body || {};
    const update = await updateRideDriverLocation({
      rideId: req.params.rideId,
      driverId: partnerId,
      coordinates: [Number(lng), Number(lat)],
      heading,
      speed,
    });
    getSocketServer()
      ?.to(getRideRoom(req.params.rideId))
      .emit(SOCKET_EVENTS.RIDE_DRIVER_LOCATION_UPDATED, {
        ...update,
        lat: update.coordinates[1],
        lng: update.coordinates[0],
      });
    void (async () => {
      const { checkTaxiArrivingSoon } = await import('../../../core/notifications/arrivingSoon.service.js');
      await checkTaxiArrivingSoon({
        rideId: req.params.rideId,
        lat: update.coordinates[1],
        lng: update.coordinates[0],
        speed: update.speed,
        emitInApp: (eventPayload) => {
          getSocketServer()?.to(getRideRoom(req.params.rideId)).emit('driver:arriving_soon', eventPayload);
        },
      });
    })().catch(() => {});
    mirrorRideDriverLocation({
      rideId: req.params.rideId,
      coordinates: update.coordinates,
      heading: update.heading,
      speed: update.speed,
    }).catch(() => {});
    return sendResponse(res, 200, 'Location updated', update);
  } catch (error) {
    return fail(res, error, 'Failed to update location');
  }
};
