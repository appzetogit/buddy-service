import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { runRedisCommand } from '../shared/redisClient.js';
import { Ride } from '../user/models/Ride.js';
import { User } from '../user/models/User.js';
import { UserWallet } from '../user/models/UserWallet.js';
import { Driver } from '../driver/models/Driver.js';
import { Vehicle } from '../admin/models/Vehicle.js';
import { WalletTransaction } from '../driver/models/WalletTransaction.js';
import { applyDriverWalletAdjustment, estimateRideDriverEarnings, settleCompletedRideWallet } from '../driver/services/walletService.js';
import { incrementDriverTodaySummaryForCompletedRide } from '../driver/services/driverTodaySummaryService.js';
import { matchDrivers } from './matchingService.js';
import {
  RIDE_LIVE_STATUS,
  RIDE_STATUS,
} from '../constants/index.js';
import { Delivery } from '../user/models/Delivery.js';
import { getRideRoom, hasDriverAccepted, isReservation, resolveSetPriceForRide, serializeRideRealtime } from './rideService.js';
import { hasCod, noShowAvailableAt, rideCashPortion } from './codAdvance.js';
import { SOCKET_EVENTS } from '../socket/events.js';
import { resolveTransportDispatchConfig } from './transportSettingsService.js';
import { sendPushNotificationToEntities } from './pushNotificationService.js';
import { ApiError } from '../../../utils/ApiError.js';

export const OUTSTATION_AUTO_EXPIRE_HOURS = 3.5;
export const OUTSTATION_AUTO_EXPIRE_MS = OUTSTATION_AUTO_EXPIRE_HOURS * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const REANNOUNCE_EVERY_MS = 4 * HOUR_MS;

/// Until when a booking waits for a driver. Ride now: 3.5 hours. Booked ahead: until 2 hours before pickup, so the
/// customer still has time to arrange something else; a pickup too close for that keeps the 3.5 hours, ending
/// 30 minutes before pickup at the latest.
export const driverSearchExpiresAt = ({ createdAt, scheduledAt }) => {
  const plain = new Date(createdAt).getTime() + OUTSTATION_AUTO_EXPIRE_MS;
  const pickup = scheduledAt ? new Date(scheduledAt).getTime() : NaN;
  if (!Number.isFinite(pickup)) return plain;
  return Math.max(pickup - 2 * HOUR_MS, Math.min(plain, pickup - HOUR_MS / 2));
};

const activeDispatches = new Map();
let ioInstance = null;
const scheduledDispatchTimers = new Map();
const dispatchLeaseRefreshTimers = new Map();
const lateDriverNotificationTimestamps = new Map();
const lateDriverNotificationInflight = new Map();
let dispatchRecoveryTimer = null;

const DISPATCH_INSTANCE_ID = `${process.pid}:${crypto.randomUUID()}`;
const DISPATCH_LEASE_TTL_MS = 90_000;
const DISPATCH_LEASE_REFRESH_MS = 30_000;
const DISPATCH_RECOVERY_INTERVAL_MS = 30_000;
const LATE_DRIVER_NOTIFICATION_COOLDOWN_MS = 10_000;

/// How long before a scheduled ride's pickup time the search for a driver
/// begins. A scheduled trip should already have a captain assigned by the time
/// the rider is due to leave, so dispatch fires this many minutes early rather
/// than exactly at pickup. Override with SCHEDULED_DISPATCH_LEAD_MINUTES.
const SCHEDULED_DISPATCH_LEAD_MINUTES = Math.max(
  0,
  Number(process.env.SCHEDULED_DISPATCH_LEAD_MINUTES ?? 15) || 0,
);
const SCHEDULED_DISPATCH_LEAD_MS = SCHEDULED_DISPATCH_LEAD_MINUTES * 60 * 1000;

const roundMoney = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

/// Straight-line metres between two GeoJSON `[lng, lat]` pairs.
///
/// Good enough for the "x km away" line on an offer card — the driver is being
/// told roughly how far the pickup is, not given a route.
const distanceBetweenCoordsMeters = (from, to) => {
  if (!Array.isArray(from) || !Array.isArray(to) || from.length < 2 || to.length < 2) {
    return null;
  }

  const [fromLng, fromLat] = from.map(Number);
  const [toLng, toLat] = to.map(Number);
  if ([fromLng, fromLat, toLng, toLat].some((value) => !Number.isFinite(value))) {
    return null;
  }

  const EARTH_RADIUS_M = 6371000;
  const toRadians = (deg) => (deg * Math.PI) / 180;
  const dLat = toRadians(toLat - fromLat);
  const dLng = toRadians(toLng - fromLng);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(fromLat)) * Math.cos(toRadians(toLat)) * Math.sin(dLng / 2) ** 2;

  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

/// Empty rather than "0.0" when unknown, so the card can hide the line instead
/// of claiming the pickup is zero kilometres away.
const formatOfferKm = (meters) => {
  const value = Number(meters);
  if (!Number.isFinite(value) || value < 0) return '';
  return (value / 1000).toFixed(1);
};

const formatOfferFare = (fare) => {
  const value = Number(fare);
  if (!Number.isFinite(value)) return '';
  return String(Math.round(value));
};
const getDispatchLeaseKey = (rideId) => `dispatch:lease:${String(rideId)}`;

const renewDispatchLease = async (rideId) => {
  const result = await runRedisCommand(
    async (client) => client.eval(
      `
        if redis.call('get', KEYS[1]) == ARGV[1] then
          return redis.call('pexpire', KEYS[1], ARGV[2])
        end
        return 0
      `,
      {
        keys: [getDispatchLeaseKey(rideId)],
        arguments: [DISPATCH_INSTANCE_ID, String(DISPATCH_LEASE_TTL_MS)],
      },
    ),
    { label: `dispatch lease renew ${rideId}` },
  );

  return !result.ok || Number(result.value || 0) === 1;
};

const releaseDispatchLease = async (rideId) => {
  await runRedisCommand(
    async (client) => client.eval(
      `
        if redis.call('get', KEYS[1]) == ARGV[1] then
          return redis.call('del', KEYS[1])
        end
        return 0
      `,
      {
        keys: [getDispatchLeaseKey(rideId)],
        arguments: [DISPATCH_INSTANCE_ID],
      },
    ),
    { label: `dispatch lease release ${rideId}` },
  ).catch(() => null);
};

const stopDispatchLeaseRefresh = (rideId) => {
  const key = String(rideId);
  const timer = dispatchLeaseRefreshTimers.get(key);
  if (!timer) {
    return;
  }

  clearInterval(timer);
  dispatchLeaseRefreshTimers.delete(key);
};

const startDispatchLeaseRefresh = (rideId) => {
  const key = String(rideId);
  if (dispatchLeaseRefreshTimers.has(key)) {
    return;
  }

  const timer = setInterval(() => {
    renewDispatchLease(key)
      .then((stillOwned) => {
        if (!stillOwned) {
          stopDispatchFlow(key, { releaseLease: false });
        }
      })
      .catch(() => {});
  }, DISPATCH_LEASE_REFRESH_MS);

  timer.unref?.();
  dispatchLeaseRefreshTimers.set(key, timer);
};

const ensureDispatchLease = async (rideId) => {
  const result = await runRedisCommand(
    async (client) => {
      const key = getDispatchLeaseKey(rideId);
      const acquired = await client.set(key, DISPATCH_INSTANCE_ID, {
        NX: true,
        PX: DISPATCH_LEASE_TTL_MS,
      });

      if (acquired === 'OK') {
        return { owned: true };
      }

      const currentOwner = await client.get(key);
      if (currentOwner === DISPATCH_INSTANCE_ID) {
        await client.pExpire(key, DISPATCH_LEASE_TTL_MS);
        return { owned: true };
      }

      return {
        owned: false,
        currentOwner: currentOwner || '',
      };
    },
    { label: `dispatch lease acquire ${rideId}` },
  );

  if (!result.ok) {
    return true;
  }

  if (!result.value?.owned) {
    stopDispatchLeaseRefresh(rideId);
    return false;
  }

  startDispatchLeaseRefresh(rideId);
  return true;
};

const ensureUserWallet = async (userId, session = null) => {
  if (!userId) {
    return;
  }

  await UserWallet.updateOne(
    { userId },
    { $setOnInsert: { userId, balance: 0, refundWallet: 0, transactions: [] } },
    { upsert: true, session },
  );
};

const normalizeRideTransportType = (ride) => {
  const serviceType = String(ride?.serviceType || '').trim().toLowerCase();
  const transportType = String(ride?.transport_type || '').trim().toLowerCase();

  if (serviceType === 'parcel') {
    return transportType === 'both' ? 'delivery' : (transportType || 'delivery');
  }

  if (serviceType === 'intercity' || serviceType === 'outstation') {
    return 'intercity';
  }

  if (transportType === 'all' || transportType === 'both' || !transportType) {
    return 'taxi';
  }

  return transportType;
};

const computeCancellationFeeAmount = ({ ride, feeType, feeValue }) => {
  const baseAmount = Math.max(roundMoney(ride?.fare || 0), roundMoney(ride?.baseFare || 0), 0);
  const normalizedValue = Math.max(roundMoney(feeValue || 0), 0);
  const normalizedType = String(feeType || 'percentage').trim().toLowerCase();

  if (normalizedValue <= 0) {
    return 0;
  }

  if (normalizedType === 'fixed') {
    return normalizedValue;
  }

  return Math.min(roundMoney((baseAmount * normalizedValue) / 100), baseAmount);
};

const resolveCancellationPricing = async (ride, session) => {
  if (!ride?.vehicleTypeId) {
    return null;
  }

  return resolveSetPriceForRide({
    serviceLocationId: ride.service_location_id || null,
    transportType: normalizeRideTransportType(ride),
    vehicleTypeId: ride.vehicleTypeId,
  });
};

const matchDispatchDrivers = async ({
  ride,
  radius,
  dispatchVehicleTypeIds,
}) => {
  const sharedOptions = {
    maxDistance: radius,
    vehicleTypeId: ride.vehicleTypeId,
    vehicleTypeIds: dispatchVehicleTypeIds,
    serviceType: ride.serviceType,
    // Scheduled ride: only gig riders who booked the slot covering its pickup time.
    scheduledAt: ride.scheduledAt || null,
    // Cash the driver would collect (COD remainder): only drivers with cash headroom are offered it.
    cashDue: rideCashPortion(ride),
  };

  let result = await matchDrivers(ride.pickupLocation.coordinates, {
    ...sharedOptions,
    serviceLocationId: ride.service_location_id || null,
  });

  if (!result.drivers.length && ride.service_location_id) {
    result = await matchDrivers(ride.pickupLocation.coordinates, {
      ...sharedOptions,
      serviceLocationId: null,
    });
  }

  return result;
};

export const applyUserWalletAdjustment = async ({
  userId,
  amount,
  kind,
  title,
  referenceKey,
  walletField = 'balance',
  provider = 'ride_cancellation',
  session = null,
  requireSufficientFunds = false,
}) => {
  const normalizedAmount = roundMoney(amount);
  const normalizedKind = kind === 'debit' ? 'debit' : 'credit';
  const normalizedField = walletField === 'refundWallet' ? 'refundWallet' : 'balance';
  const normalizedReferenceKey = String(referenceKey || '').trim();

  if (!userId || normalizedAmount <= 0 || !normalizedReferenceKey) {
    return { status: 'skipped', amount: 0 };
  }

  await ensureUserWallet(userId, session);

  const existing = await UserWallet.findOne({
    userId,
    'transactions.referenceKey': normalizedReferenceKey,
  })
    .select('_id')
    .session(session)
    .lean();

  if (existing) {
    return { status: 'existing', amount: normalizedAmount };
  }

  const tx = {
    kind: normalizedKind,
    amount: normalizedAmount,
    title: String(title || '').trim(),
    provider,
    referenceKey: normalizedReferenceKey,
  };

  // The key is checked again in the write itself: two calls at once must not both apply.
  const updateFilter = { userId, 'transactions.referenceKey': { $ne: normalizedReferenceKey } };
  if (normalizedKind === 'debit' && requireSufficientFunds) {
    updateFilter[normalizedField] = { $gte: normalizedAmount };
  }

  const updateResult = await UserWallet.updateOne(
    updateFilter,
    {
      $inc: { [normalizedField]: normalizedKind === 'credit' ? normalizedAmount : -normalizedAmount },
      $push: { transactions: { $each: [tx] } },
    },
    { session },
  );

  if (!updateResult?.modifiedCount) {
    const appliedMeanwhile = await UserWallet.exists({ userId, 'transactions.referenceKey': normalizedReferenceKey }).session(session);
    if (appliedMeanwhile) {
      return { status: 'existing', amount: normalizedAmount };
    }
    return { status: requireSufficientFunds ? 'insufficient_funds' : 'not_modified', amount: normalizedAmount };
  }

  return { status: 'applied', amount: normalizedAmount };
};

const applyDriverWalletAdjustmentByReference = async ({
  driverId,
  amount,
  rideId = null,
  description,
  referenceKey,
  metadata = {},
  session = null,
}) => {
  const normalizedAmount = roundMoney(amount);
  const normalizedReferenceKey = String(referenceKey || '').trim();

  if (!driverId || !normalizedAmount || !normalizedReferenceKey) {
    return { status: 'skipped', amount: normalizedAmount, walletResult: null };
  }

  const existing = await WalletTransaction.findOne({
    driverId,
    'metadata.referenceKey': normalizedReferenceKey,
  })
    .select('_id')
    .session(session)
    .lean();

  if (existing) {
    return { status: 'existing', amount: normalizedAmount, walletResult: null };
  }

  const walletResult = await applyDriverWalletAdjustment({
    driverId,
    amount: normalizedAmount,
    type: 'adjustment',
    rideId,
    description,
    metadata: {
      ...metadata,
      referenceKey: normalizedReferenceKey,
    },
    session,
  });

  return { status: 'applied', amount: normalizedAmount, walletResult };
};

export const settleUserCancellationFee = async (ride, session) => {
  // No driver had accepted yet, so nobody lost anything: no fee.
  if (!ride?.driverId) {
    return { feeAmount: 0, userDebitStatus: 'none', driverCreditStatus: 'none', driverWalletResult: null };
  }
  const pricing = await resolveCancellationPricing(ride, session);
  const feeAmount = computeCancellationFeeAmount({
    ride,
    feeType: pricing?.user_cancellation_fee_type,
    feeValue: pricing?.user_cancellation_fee,
  });

  if (feeAmount <= 0) {
    return { feeAmount: 0, userDebitStatus: 'none', driverCreditStatus: 'none', driverWalletResult: null };
  }

  const feeReferenceBase = `ride-cancel:user:${String(ride._id)}`;
  const userDebit = await applyUserWalletAdjustment({
    userId: ride.userId,
    amount: feeAmount,
    kind: 'debit',
    title: `Ride cancellation fee for booking ${String(ride._id).slice(-6)}`,
    referenceKey: `${feeReferenceBase}:user-debit`,
    session,
    requireSufficientFunds: true,
  });

  let driverCredit = { status: 'skipped', walletResult: null };
  const shouldCreditDriver =
    ['applied', 'existing'].includes(userDebit.status) &&
    String(pricing?.cancellation_fee_goes_to || 'admin').trim().toLowerCase() === 'driver' &&
    ride.driverId;

  if (shouldCreditDriver) {
    driverCredit = await applyDriverWalletAdjustmentByReference({
      driverId: ride.driverId,
      amount: feeAmount,
      rideId: ride._id,
      description: `Cancellation fee received for booking ${String(ride._id).slice(-6)}`,
      referenceKey: `${feeReferenceBase}:driver-credit`,
      metadata: {
        source: 'ride_cancellation_fee',
        cancelledBy: 'user',
        counterpartyRole: 'user',
        counterpartyId: String(ride.userId),
      },
      session,
    });
  }

  return {
    feeAmount,
    userDebitStatus: userDebit.status,
    driverCreditStatus: driverCredit.status,
    driverWalletResult: driverCredit.walletResult || null,
  };
};

const settleDriverCancellationFee = async (ride, session) => {
  const pricing = await resolveCancellationPricing(ride, session);
  const feeAmount = computeCancellationFeeAmount({
    ride,
    feeType: pricing?.driver_cancellation_fee_type,
    feeValue: pricing?.driver_cancellation_fee,
  });

  if (feeAmount <= 0 || !ride?.driverId) {
    return { feeAmount: 0, driverDebitStatus: 'none', userCreditStatus: 'none', driverWalletResult: null };
  }

  const feeReferenceBase = `ride-cancel:driver:${String(ride._id)}`;
  const driverDebit = await applyDriverWalletAdjustmentByReference({
    driverId: ride.driverId,
    amount: -feeAmount,
    rideId: ride._id,
    description: `Scheduled ride cancellation fee for booking ${String(ride._id).slice(-6)}`,
    referenceKey: `${feeReferenceBase}:driver-debit`,
    metadata: {
      source: 'ride_cancellation_fee',
      cancelledBy: 'driver',
      counterpartyRole: 'user',
      counterpartyId: String(ride.userId),
    },
    session,
  });

  let userCredit = { status: 'skipped' };
  if (['applied', 'existing'].includes(driverDebit.status) && ride.userId) {
    userCredit = await applyUserWalletAdjustment({
      userId: ride.userId,
      amount: feeAmount,
      kind: 'credit',
      title: `Driver cancellation compensation for booking ${String(ride._id).slice(-6)}`,
      referenceKey: `${feeReferenceBase}:user-credit`,
      walletField: 'refundWallet',
      provider: 'ride_cancellation_refund',
      session,
    });
  }

  return {
    feeAmount,
    driverDebitStatus: driverDebit.status,
    userCreditStatus: userCredit.status,
    driverWalletResult: driverDebit.walletResult || null,
  };
};

export const getUserRoom = (userId) => `taxi:user:${userId}`;
export const getDriverRoom = (driverId) => `taxi:driver:${driverId}`;
export const getAdminRoom = () => 'admin:broadcast';

/**
 * Sends the ride state to the ride room. The passenger (their own room) gets the ride code; everyone else in the
 * room, the driver included, gets the same state without it. Returns the full state for callers that mirror it.
 */
export const emitRideStateToRoom = (io, ride, event = 'ride:state') => {
  const state = serializeRideRealtime(ride);
  const room = getRideRoom(ride._id);
  const userId = ride.userId?._id || ride.userId;
  if (!userId) {
    io.to(room).emit(event, { ...state, otp: '' });
    return state;
  }
  const userRoom = getUserRoom(userId);
  io.to(room).except(userRoom).emit(event, { ...state, otp: '' });
  io.to(userRoom).emit(event, state);
  return state;
};

export const setSocketServer = (io) => {
  ioInstance = io;
};

export const getSocketServer = () => ioInstance;

export const joinRideRoom = (socket, rideId) => {
  socket.join(getRideRoom(rideId));
};

export const addSocketSubscriptions = (socket, { role, entityId }) => {
  if (role === 'admin') {
    socket.join(getAdminRoom());
    return;
  }

  if (role === 'user') {
    socket.join(getUserRoom(entityId));
    return;
  }

  if (role === 'driver') {
    socket.join(getDriverRoom(entityId));
  }
};

const getDispatchVehicleTypeIds = (ride) => {
  const ids = [
    ...(Array.isArray(ride.dispatchVehicleTypeIds) ? ride.dispatchVehicleTypeIds : []),
    ride.vehicleTypeId,
  ];

  return [...new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))];
};

const normalizeDispatchDriverIds = (value) => [...new Set(
  (Array.isArray(value) ? value : [value])
    .map((id) => String(id || '').trim())
    .filter(Boolean),
)];

const getPersistedDispatchTracking = (ride = {}) => ({
  notifiedDriverIds: normalizeDispatchDriverIds(ride?.dispatchTracking?.notifiedDriverIds),
  rejectedDriverIds: normalizeDispatchDriverIds(ride?.dispatchTracking?.rejectedDriverIds),
});

const hydrateDispatchStateFromRide = (ride) => {
  if (!ride?._id) {
    return getDispatchState('');
  }

  const persistedTracking = getPersistedDispatchTracking(ride);
  const currentState = getDispatchState(ride._id);
  const nextNotifiedDriverIds = normalizeDispatchDriverIds([
    ...persistedTracking.notifiedDriverIds,
    ...currentState.notifiedDriverIds,
  ]);
  const nextRejectedDriverIds = normalizeDispatchDriverIds([
    ...persistedTracking.rejectedDriverIds,
    ...currentState.rejectedDriverIds,
  ]);

  if (
    nextNotifiedDriverIds.length !== currentState.notifiedDriverIds.length ||
    nextRejectedDriverIds.length !== currentState.rejectedDriverIds.length
  ) {
    return saveDispatchState(ride._id, {
      notifiedDriverIds: nextNotifiedDriverIds,
      rejectedDriverIds: nextRejectedDriverIds,
    });
  }

  return currentState;
};

const persistDispatchTrackingProgress = async ({
  rideId,
  notifiedDriverIds = [],
  rejectedDriverIds = [],
  reset = false,
  resetNotified = false,
} = {}) => {
  if (!rideId) {
    return;
  }

  const safeNotifiedDriverIds = normalizeDispatchDriverIds(notifiedDriverIds);
  const safeRejectedDriverIds = normalizeDispatchDriverIds(rejectedDriverIds);
  const update = reset
    ? {
        $set: {
          'dispatchTracking.notifiedDriverIds': [],
          'dispatchTracking.rejectedDriverIds': [],
          'dispatchTracking.lastDispatchAttemptAt': null,
        },
      }
    : {
        $set: {
          'dispatchTracking.lastDispatchAttemptAt': new Date(),
        },
      };

  if (!reset) {
    if (resetNotified) {
      update.$set = {
        ...(update.$set || {}),
        'dispatchTracking.notifiedDriverIds': safeNotifiedDriverIds,
      };
    } else if (safeNotifiedDriverIds.length) {
      update.$addToSet = {
        ...(update.$addToSet || {}),
        'dispatchTracking.notifiedDriverIds': { $each: safeNotifiedDriverIds },
      };
    }
  }

  if (!reset && safeRejectedDriverIds.length) {
    update.$addToSet = {
      ...(update.$addToSet || {}),
      'dispatchTracking.rejectedDriverIds': { $each: safeRejectedDriverIds },
    };
  }

  await Ride.updateOne({ _id: rideId }, update);
};

const emitToSocket = (socketId, event, payload) => {
  if (ioInstance && socketId) {
    ioInstance.to(socketId).emit(event, payload);
  }
};

const emitToRoom = (room, event, payload) => {
  if (ioInstance) {
    ioInstance.to(room).emit(event, payload);
  }
};

export const notifyUserAccountDeleted = (userId) => {
  if (!userId) return;
  emitToRoom(getUserRoom(userId), 'account:deleted', {
    reason: 'delete_request_approved',
  });
};

export const emitToDriver = (driverId, event, payload) => {
  if (driverId) {
    emitToRoom(getDriverRoom(driverId), event, payload);
  }
};

export const emitToAdmins = (event, payload) => {
  emitToRoom(getAdminRoom(), event, payload);
};

const clearDispatchTimer = (rideId) => {
  const state = activeDispatches.get(String(rideId));

  if (state?.timer) {
    clearTimeout(state.timer);
  }
};

const clearScheduledDispatchTimer = (rideId) => {
  const key = String(rideId);
  const timer = scheduledDispatchTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    scheduledDispatchTimers.delete(key);
  }
};

export const stopDispatchFlow = (rideId, { releaseLease = true } = {}) => {
  clearDispatchTimer(rideId);
  clearScheduledDispatchTimer(rideId);
  stopDispatchLeaseRefresh(rideId);
  activeDispatches.delete(String(rideId));

  if (releaseLease) {
    releaseDispatchLease(rideId).catch(() => null);
  }
};

export const restartRideDispatchWithLatestFare = async (rideId) => {
  if (!rideId) {
    return;
  }

  const state = getDispatchState(rideId);
  closeDriverRequestWindow(rideId, [
    ...state.driverIds,
    ...state.notifiedDriverIds,
    ...state.rejectedDriverIds,
  ]);
  stopDispatchFlow(rideId, { releaseLease: false });
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);

  const ride = await Ride.findById(rideId).populate('userId', 'name phone countryCode profileImage');
  if (!ride || ride.status !== RIDE_STATUS.SEARCHING || ride.liveStatus !== RIDE_LIVE_STATUS.SEARCHING) {
    return;
  }

  await startDispatchFlow(ride);
};

const getDispatchState = (rideId) => {
  const rideKey = String(rideId);
  const state = activeDispatches.get(rideKey) || {};

  return {
    radiusIndex: Number.isInteger(state.radiusIndex) ? state.radiusIndex : 0,
    timer: state.timer || null,
    driverIds: Array.isArray(state.driverIds) ? state.driverIds : [],
    notifiedDriverIds: Array.isArray(state.notifiedDriverIds) ? state.notifiedDriverIds : [],
    rejectedDriverIds: Array.isArray(state.rejectedDriverIds) ? state.rejectedDriverIds : [],
  };
};

const saveDispatchState = (rideId, nextState = {}) => {
  const rideKey = String(rideId);
  const currentState = getDispatchState(rideKey);

  activeDispatches.set(rideKey, {
    ...currentState,
    ...nextState,
  });

  return activeDispatches.get(rideKey);
};

const hasLocalDispatchFlow = (rideId) => {
  const key = String(rideId);
  return activeDispatches.has(key) ||
    scheduledDispatchTimers.has(key) ||
    dispatchLeaseRefreshTimers.has(key);
};

const closeDriverRequestWindow = (rideId, driverIds = []) => {
  const safeDriverIds = [...new Set((Array.isArray(driverIds) ? driverIds : []).map((id) => String(id || '')).filter(Boolean))];

  for (const driverId of safeDriverIds) {
    emitToDriver(driverId, 'rideRequestClosed', {
      rideId: String(rideId),
      reason: 'search-window-expired',
    });
  }

  // The socket only reaches a driver whose app is awake; the push is what takes
  // the native card down on a phone sitting in a pocket.
  sendRideOfferClosedPush(safeDriverIds, rideId);
};

/// The real, admin-configured vehicle-type name (e.g. "Zi Mini Truck",
/// "Zi Scooty Parcel") — shown on the driver's offer so they know which of
/// their registered vehicle types this particular request is for. Distinct
/// from `serviceType` ('ride'/'parcel'), which only says whether it's a
/// passenger trip or a delivery, not which vehicle class within it.
const resolveVehicleLabel = async (vehicleTypeId) => {
  if (!vehicleTypeId) return '';
  try {
    const vehicle = await Vehicle.findById(vehicleTypeId).select('name').lean();
    return vehicle?.name || '';
  } catch {
    return '';
  }
};

const emitRideRequestToDrivers = async ({
  ride,
  targetDrivers = [],
  zone = null,
  effectiveRadius = 0,
  dispatchVehicleTypeIds = [],
  dispatchConfig,
  attemptIndex = 0,
}) => {
  if (!ride || !targetDrivers.length) {
    return;
  }

  const requestExpiresAt = new Date(Date.now() + dispatchConfig.retryDelayMs).toISOString();
  // Resolved once per dispatch wave, not per driver — every driver in this
  // wave is being offered the same ride, so the label is identical for all
  // of them.
  const vehicleLabel = await resolveVehicleLabel(ride.vehicleTypeId);
  // Same fare for every driver in this wave, so the estimate is computed once, not per driver.
  const riderEarning = (await estimateRideDriverEarnings(ride).catch(() => null))?.earnings ?? 0;

  for (const driver of targetDrivers) {
    emitToDriver(driver._id, 'rideRequest', {
      rideId: String(ride._id),
      type: ride.serviceType || 'ride',
      serviceType: ride.serviceType || 'ride',
      orderKind: 'taxi',
      riderEarning,
      userId: String(ride.userId),
      user: {
        id: ride.userId?._id ? String(ride.userId._id) : String(ride.userId || ''),
        name: ride.userId?.name || 'Customer',
        phone: ride.userId?.phone || '',
        countryCode: ride.userId?.countryCode || '',
      },
      pickupLocation: ride.pickupLocation,
      pickupAddress: ride.pickupAddress || '',
      dropLocation: ride.dropLocation,
      dropAddress: ride.dropAddress || '',
      scheduledAt: ride.scheduledAt || null,
      estimatedDistanceMeters: ride.estimatedDistanceMeters || 0,
      estimatedDurationMinutes: ride.estimatedDurationMinutes || 0,
      vehicleTypeId: ride.vehicleTypeId ? String(ride.vehicleTypeId) : null,
      vehicleTypeIds: dispatchVehicleTypeIds,
      vehicleLabel,
      vehicleIconType: ride.vehicleIconType,
      vehicleIconUrl: ride.vehicleIconUrl || '',
      fare: ride.fare,
      baseFare: Number(ride.baseFare || ride.fare || 0),
      surgeMultiplier: Number(ride.surge?.multiplier || 1),
      bookingMode: ride.bookingMode || 'normal',
      pricingNegotiationMode: ride.pricingNegotiationMode || 'none',
      biddingStatus: ride.biddingStatus || 'none',
      bidding: ride.pricingNegotiationMode === 'driver_bid'
        ? {
            enabled: true,
            baseFare: Number(ride.baseFare || ride.fare || 0),
            bidFloorFare: Number(ride.bidFloorFare ?? ride.baseFare ?? ride.fare ?? 0),
            userMaxBidFare: Number(ride.userMaxBidFare || ride.fare || 0),
            bidCeilingMaxFare: Number(ride.bidCeilingMaxFare || ride.userMaxBidFare || ride.fare || 0),
            bidStepAmount: Number(ride.bidStepAmount || 10),
          }
        : {
            enabled: false,
          },
      fareIncreaseWaitMinutes: Number(ride.fareIncreaseWaitMinutes || 0),
      nextFareIncreaseAt: ride.nextFareIncreaseAt || null,
      paymentMethod: ride.paymentMethod,
      parcel: ride.parcel || null,
      intercity: ride.intercity || null,
      radius: effectiveRadius,
      // How far this rider is from the pickup - shown on the offer card.
      pickupDistanceKm: Number(
        (distanceBetweenCoordsMeters(driver?.location?.coordinates, ride.pickupLocation?.coordinates) / 1000).toFixed(1),
      ) || 0,
      attempt: attemptIndex + 1,
      maxAttempts: dispatchConfig.maxAttempts,
      acceptRejectDurationSeconds: dispatchConfig.retryWindowSeconds,
      expiresInSeconds: dispatchConfig.retryWindowSeconds,
      requestExpiresAt,
      zoneId: zone?._id ? String(zone._id) : null,
    });
  }

  // Sent per driver, not as one multicast: the card shows how far *this*
  // driver is from the pickup, which differs for each of them.
  for (const driver of targetDrivers) {
    sendPushNotificationToEntities({
      driverIds: [String(driver._id)],
      title: ride.serviceType === 'parcel' ? 'New delivery request' : 'New ride request',
      body: ride.pickupAddress
        ? `Pickup: ${ride.pickupAddress}`
        : 'A new booking is waiting for your response.',
      // Data-only. A `notification` block would be swallowed by the system tray
      // while the driver's app is backgrounded, and the native full-screen card
      // would never post — which is the whole point of this push.
      dataOnly: true,
      data: {
        type: 'ride_request',
        rideId: String(ride._id),
        serviceType: ride.serviceType || 'ride',
        orderKind: 'taxi',
        riderEarning: String(riderEarning),
        paymentMethod: ride.paymentMethod || '',
        userId: String(ride.userId?._id || ride.userId || ''),
        // Everything below is what the native card renders. It has to be
        // drawable with the app killed and no network, so anything missing here
        // simply cannot be shown.
        fare: formatOfferFare(ride.fare),
        riderName: ride.userId?.name || 'Customer',
        riderImage: ride.userId?.profileImage || '',
        pickupAddress: ride.pickupAddress || '',
        dropAddress: ride.dropAddress || '',
        // Multi-pickup parcel: every pickup address, one per line (empty otherwise).
        pickupStops: (Array.isArray(ride.parcel?.pickupStops) && ride.parcel.pickupStops.length > 1)
          ? ride.parcel.pickupStops.map((s) => String(s?.address || '').replace(/\n/g, ' ')).join('\n')
          : '',
        // Same order as pickupStops: how far this driver is from each pickup (km, '' if unknown).
        pickupStopKms: (Array.isArray(ride.parcel?.pickupStops) && ride.parcel.pickupStops.length > 1)
          ? ride.parcel.pickupStops
            .map((s) => {
              const m = distanceBetweenCoordsMeters(driver?.location?.coordinates, s?.location?.coordinates);
              return m == null ? '' : formatOfferKm(m);
            })
            .join('\n')
          : '',
        pickupDistanceKm: formatOfferKm(
          distanceBetweenCoordsMeters(
            driver?.location?.coordinates,
            ride.pickupLocation?.coordinates,
          ),
        ),
        tripDistanceKm: formatOfferKm(ride.estimatedDistanceMeters),
        vehicleIconType: ride.vehicleIconType || '',
        // The real catalog name ("Zi Mini Truck") when the vehicle resolved;
        // falls back to the generic type only if it didn't (e.g. a ride with
        // no vehicleTypeId at all), so the card is never blank.
        vehicleLabel: vehicleLabel || (ride.serviceType === 'parcel' ? 'Parcel' : 'Ride'),
        expiresInSeconds: String(dispatchConfig.retryWindowSeconds),
      },
    }).catch((error) => {
      console.error('Failed to send driver ride-request push notification', error);
    });
  }
};

/// Tells a driver's phone to take the offer card down.
///
/// Without this the native card outlives the offer: a ride cancelled, taken by
/// someone else, or simply expired leaves a full-screen card on a parked
/// driver's phone with a countdown that has already run out. The socket event
/// only reaches an app that is awake, which is exactly the case the card exists
/// to cover.
export const sendRideOfferClosedPush = (driverIds = [], rideId) => {
  const ids = [...new Set((driverIds || []).map((id) => String(id || '')).filter(Boolean))];
  if (!ids.length || !rideId) {
    return;
  }

  sendPushNotificationToEntities({
    driverIds: ids,
    title: 'Ride request closed',
    body: 'This booking is no longer available.',
    dataOnly: true,
    data: {
      type: 'ride_request_closed',
      rideId: String(rideId),
    },
  }).catch((error) => {
    console.error('Failed to send ride-request-closed push notification', error);
  });
};

export const markDriverRejectedFromDispatch = async (rideId, driverId) => {
  if (!rideId || !driverId) {
    return;
  }

  const state = getDispatchState(rideId);
  const rejectedDriverIds = [...new Set([...state.rejectedDriverIds, String(driverId)])];

  saveDispatchState(rideId, { rejectedDriverIds });
  await persistDispatchTrackingProgress({ rideId, rejectedDriverIds: [String(driverId)] });
};

/**
 * COD with an advance: give the advance back to the rider's WALLET (never the gateway) when the ride is
 * cancelled. Idempotent: the ride is flipped to advanceStatus 'refunded' first and the wallet credit carries a
 * per-ride reference key, so a repeat call (or the safety-net sweep) is a no-op. If the credit itself fails the
 * flip is undone so the sweep tries again.
 */
export const refundCodAdvanceToWallet = async (ride, { feeDeducted = 0 } = {}) => {
  if (!ride?._id || !hasCod(ride)) {
    return { refunded: false, reason: 'not_cod', consumedFee: 0 };
  }
  const advance = roundMoney(Number(ride.cod.advanceAmount || 0));
  const fee = Math.max(0, Number(feeDeducted) || 0);
  const refundable = roundMoney(Math.max(0, advance - fee));
  const claimed = await Ride.findOneAndUpdate(
    { _id: ride._id, 'cod.advanceStatus': 'paid' },
    { $set: { 'cod.advanceStatus': 'refunded', 'cod.refundedAmount': refundable, 'cod.refundedAt': new Date() } },
    { new: true },
  );
  if (!claimed) {
    return { refunded: ride.cod.advanceStatus === 'refunded', status: 'nothing_to_refund', consumedFee: 0 };
  }
  try {
    if (refundable > 0) {
      await applyUserWalletAdjustment({
        userId: ride.userId,
        amount: refundable,
        kind: 'credit',
        title: `Advance refund for cancelled booking ${String(ride._id).slice(-6)}`,
        referenceKey: `refund:cod-advance:${String(ride._id)}`,
        walletField: 'balance',
        provider: 'ride_cod_advance_refund',
      });
    }
  } catch (error) {
    await Ride.updateOne({ _id: ride._id, 'cod.advanceStatus': 'refunded' }, { $set: { 'cod.advanceStatus': 'paid', 'cod.refundedAmount': 0, 'cod.refundedAt': null } });
    throw error;
  }
  emitToRoom(getUserRoom(ride.userId), 'rideRefundProcessed', {
    rideId: String(ride._id),
    amount: refundable,
    refundMethod: 'wallet',
    message: `Advance of ₹${refundable.toFixed(0)} credited to your Buddy Wallet.`,
  });
  return { refunded: true, amount: refundable, refundMethod: 'wallet', consumedFee: Math.min(fee, advance) };
};

/// A COD ride that ended cheaper than its advance: the part of the advance above the final fare goes back to the wallet.
export const refundCodAdvanceExcess = async (rideOrId) => {
  const ride = rideOrId?._id && rideOrId.cod ? rideOrId : await Ride.findById(rideOrId).lean();
  if (!ride || !hasCod(ride) || ride.cod.advanceStatus !== 'paid' || Number(ride.cod.refundedAmount || 0) > 0) {
    return { refunded: false };
  }
  const excess = roundMoney(Math.max(0, Number(ride.cod.advanceAmount || 0) - Number(ride.fare || 0)));
  if (excess <= 0) return { refunded: false };
  const claimed = await Ride.findOneAndUpdate(
    { _id: ride._id, 'cod.refundedAmount': { $lte: 0 } },
    { $set: { 'cod.refundedAmount': excess, 'cod.refundedAt': new Date() } },
    { new: true },
  );
  if (!claimed) return { refunded: false };
  try {
    await applyUserWalletAdjustment({
      userId: ride.userId,
      amount: excess,
      kind: 'credit',
      title: `Advance difference refund for ride ${String(ride._id).slice(-6)}`,
      referenceKey: `refund:cod-advance-excess:${String(ride._id)}`,
      walletField: 'balance',
      provider: 'ride_cod_advance_refund',
    });
  } catch (error) {
    await Ride.updateOne({ _id: ride._id }, { $set: { 'cod.refundedAmount': 0, 'cod.refundedAt': null } });
    throw error;
  }
  emitToRoom(getUserRoom(ride.userId), 'rideRefundProcessed', {
    rideId: String(ride._id),
    amount: excess,
    refundMethod: 'wallet',
    message: `₹${excess.toFixed(0)} returned to your Buddy Wallet (the fare ended below your advance).`,
  });
  return { refunded: true, amount: excess };
};

/// The fare of a completed ride has just been paid (app, driver QR or cash): release the driver's held earning.
/// Does nothing for a ride that is still running or already settled. Never throws - the payment is already
/// recorded, and the sweep below tries again.
export const settleRideAfterPayment = async (rideId) => {
  try {
    if (!(await Ride.exists({ _id: rideId, status: RIDE_STATUS.COMPLETED, earningHeldAt: { $ne: null }, walletSettledAt: null }))) {
      return null;
    }
    const settled = await settleCompletedRideWallet({ rideId });
    if (!settled || settled.onHold) return null;

    const { ride, wallet, transaction } = settled;
    await incrementDriverTodaySummaryForCompletedRide({ driverId: ride.driverId, driverEarnings: ride.driverEarnings, rides: 0 });
    emitToDriver(ride.driverId, 'driver:wallet:updated', {
      wallet,
      transaction,
      notification: {
        id: `ride-earning-${String(ride._id)}`,
        title: 'Ride payment received',
        body: `Your earning of Rs ${Number(ride.driverEarnings || 0).toFixed(2)} for trip #${String(ride._id).slice(-6).toUpperCase()} is released.`,
        sentAt: new Date().toISOString(),
      },
    });
    return settled;
  } catch (error) {
    console.error('Held earning not released yet for ride', String(rideId), error?.message || error);
    return null;
  }
};

const NO_SHOW_MAX_DISTANCE_METERS = 500;
const NO_SHOW_LOCATION_MAX_AGE_MS = 10 * 60 * 1000;

/// The forfeited advance, less the commission on it, goes to the driver. Keyed by the ride, so a retry pays once.
const payNoShowCompensation = async (ride) => {
  const { earnings } = await estimateRideDriverEarnings({
    ...ride,
    fare: ride.cod.advanceAmount,
    pricingSnapshot: { ...ride.pricingSnapshot, rider_platform_fee: 0 }, // the trip did not happen
  });
  const credit = await applyDriverWalletAdjustmentByReference({
    driverId: ride.driverId,
    amount: earnings,
    rideId: ride._id,
    description: `Customer did not come: advance for trip #${String(ride._id).slice(-6).toUpperCase()}`,
    referenceKey: `no-show:${String(ride._id)}`,
    metadata: { source: 'customer_no_show', advanceAmount: ride.cod.advanceAmount },
  });
  await Ride.updateOne({ _id: ride._id }, { $set: { 'cod.compensationPaidAt': new Date() } });
  return { earnings, credit };
};

/// Outstation: the driver waited at the pickup and the customer did not come. The ride is cancelled and the advance
/// is not refunded; it pays the driver for coming. Refused unless the driver is at the pickup and has waited long enough.
export const cancelRideAsNoShow = async ({ rideId, driverId }) => {
  const ride = await Ride.findOne({ _id: rideId, driverId }).lean();
  if (!ride) throw new ApiError(404, 'Assigned ride not found');
  const availableAt = noShowAvailableAt(ride);
  if (!availableAt) {
    throw new ApiError(409, 'This is only for an outstation ride with a paid advance, after you reach the pickup');
  }
  const waitMs = availableAt.getTime() - Date.now();
  if (waitMs > 0) {
    throw new ApiError(409, `Please wait ${Math.ceil(waitMs / 60000)} more minutes for the customer`);
  }
  if (ride.driverPaymentCollection?.paidAt) {
    throw new ApiError(409, 'The customer has already paid the full fare. Please contact support.');
  }
  const at = ride.lastDriverLocation;
  const distance = distanceBetweenCoordsMeters(at?.coordinates, ride.pickupLocation?.coordinates);
  const fresh = at?.updatedAt && Date.now() - new Date(at.updatedAt).getTime() <= NO_SHOW_LOCATION_MAX_AGE_MS;
  if (!fresh || distance === null || distance > NO_SHOW_MAX_DISTANCE_METERS) {
    throw new ApiError(409, 'You must be at the pickup point with location turned on');
  }

  // One write decides it: a ride started or paid meanwhile is left alone, and the refund sweep skips 'forfeited'.
  const cancelled = await Ride.findOneAndUpdate(
    {
      _id: rideId,
      driverId,
      liveStatus: RIDE_LIVE_STATUS.ARRIVING,
      status: { $nin: [RIDE_STATUS.CANCELLED, RIDE_STATUS.COMPLETED] },
      'cod.advanceStatus': 'paid',
      'driverPaymentCollection.paidAt': null,
    },
    {
      $set: {
        status: RIDE_STATUS.CANCELLED,
        liveStatus: RIDE_LIVE_STATUS.CANCELLED,
        cancelledBy: 'driver',
        cancelReason: 'Customer did not come to the pickup',
        cancelledAt: new Date(),
        'cod.advanceStatus': 'forfeited',
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!cancelled) throw new ApiError(409, 'This ride has changed. Please refresh.');

  await Promise.all([
    cancelled.deliveryId
      ? Delivery.findByIdAndUpdate(cancelled.deliveryId, { status: cancelled.status, liveStatus: cancelled.liveStatus })
      : null,
    User.updateOne({ _id: cancelled.userId, currentRideId: cancelled._id }, { currentRideId: null }),
    Driver.findByIdAndUpdate(driverId, { isOnRide: false }),
  ]);

  let earnings = 0;
  try {
    const paid = await payNoShowCompensation(cancelled);
    earnings = paid.earnings;
    if (paid.credit.walletResult?.transaction) {
      emitToDriver(driverId, 'driver:wallet:updated', {
        wallet: paid.credit.walletResult.wallet,
        transaction: paid.credit.walletResult.transaction,
      });
    }
  } catch (error) {
    console.error('No-show compensation not paid yet for ride', String(rideId), error?.message || error); // the sweep retries
  }

  const reason = `You were not at the pickup, so the driver could not start the trip. The advance of Rs ${cancelled.cod.advanceAmount} is not refunded.`;
  tellRiderRideCancelled(cancelled, reason, reason, reason);
  emitToRoom(getRideRoom(cancelled._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(cancelled._id),
    status: cancelled.status,
    liveStatus: cancelled.liveStatus,
    cancelReason: cancelled.cancelReason,
  });
  return { ride: cancelled, compensation: earnings };
};

const sweepHeldEarnings = async () => {
  // No-shows whose compensation failed. Claimed one at a time: this sweep runs in every process at once.
  const unpaidNoShow = {
    status: RIDE_STATUS.CANCELLED,
    'cod.advanceStatus': 'forfeited',
    'cod.compensationPaidAt': null,
    cancelledAt: { $lte: new Date(Date.now() - 2 * 60 * 1000) },
  };
  for (let i = 0; i < 50; i += 1) {
    const ride = await Ride.findOneAndUpdate(unpaidNoShow, { $set: { 'cod.compensationPaidAt': new Date() } }, { returnDocument: 'after' }).lean();
    if (!ride) break;
    try {
      await payNoShowCompensation(ride);
    } catch (error) {
      console.error('No-show compensation failed', String(ride._id), error?.message || error);
      await Ride.updateOne({ _id: ride._id }, { $set: { 'cod.compensationPaidAt': null } });
      break;
    }
  }

  const paid = await Ride.find({
    status: RIDE_STATUS.COMPLETED,
    earningHeldAt: { $ne: null },
    walletSettledAt: null,
    $or: [{ paymentMethod: 'cash' }, { 'driverPaymentCollection.status': { $in: ['paid', 'captured', 'completed'] } }],
  }).select('_id').limit(50).lean();
  for (const ride of paid) await settleRideAfterPayment(ride._id);
};

/// Safety net for every cancellation path: cancelled COD rides still holding an advance, and completed COD rides
/// that ended below their advance, get refunded to the wallet.
export const sweepCodAdvanceRefunds = async () => {
  try {
    await sweepHeldEarnings();
    const cancelled = await Ride.find({ status: RIDE_STATUS.CANCELLED, 'cod.enabled': true, 'cod.advanceStatus': 'paid' }).limit(50);
    for (const ride of cancelled) {
      await refundCodAdvanceToWallet(ride).catch((error) => console.error('COD advance refund failed', String(ride._id), error?.message || error));
    }
    const cheaper = await Ride.find({
      status: RIDE_STATUS.COMPLETED,
      'cod.enabled': true,
      'cod.advanceStatus': 'paid',
      'cod.refundedAmount': { $lte: 0 },
      $expr: { $gt: ['$cod.advanceAmount', '$fare'] },
    }).limit(50);
    for (const ride of cheaper) {
      await refundCodAdvanceExcess(ride).catch((error) => console.error('COD excess refund failed', String(ride._id), error?.message || error));
    }
  } catch (error) {
    console.error('COD advance refund sweep failed', error);
  }
};

export const processRideCancellationRefund = async (ride, { feeDeducted = 0 } = {}) => {
  if (!ride || !ride.userId) {
    return { refunded: false, reason: 'no_ride_or_user' };
  }

  // COD with an advance: the advance returns to the wallet first (the cancellation fee, if any, comes off it).
  // Whatever fee is left over then applies to anything the rider also paid in the app, as before.
  let codRefund = null;
  if (hasCod(ride)) {
    codRefund = await refundCodAdvanceToWallet(ride, { feeDeducted });
    feeDeducted = Math.max(0, Number(feeDeducted || 0) - Number(codRefund?.consumedFee || 0));
  }

  // Already refunded check
  if (ride.driverPaymentCollection?.status === 'refunded') {
    return { refunded: true, status: 'already_refunded' };
  }

  const isOnlinePayment = ride.paymentMethod === 'online'
    || ride.collectedVia === 'online'
    || ['paid', 'captured', 'completed'].includes(ride.driverPaymentCollection?.status);

  const rawPaidAmount = Number(
    ride.driverPaymentCollection?.amount || ride.fare || 0,
  );

  const refundableAmount = roundMoney(Math.max(0, rawPaidAmount - Number(feeDeducted || 0)));

  if (!isOnlinePayment || refundableAmount <= 0) {
    return codRefund?.refunded ? codRefund : { refunded: false, reason: 'not_paid_online_or_zero' };
  }

  const hasPaymentId = Boolean(ride.driverPaymentCollection?.providerPaymentId);
  const isPaidStatus = ['paid', 'captured', 'completed'].includes(ride.driverPaymentCollection?.status);

  // If status is still 'pending' with no payment ID, money was never captured
  if (!hasPaymentId && !isPaidStatus) {
    return codRefund?.refunded ? codRefund : { refunded: false, reason: 'payment_was_pending' };
  }

  // Every refund goes to the rider's Buddy Wallet (full paid amount, wallet + online part), never back
  // to the bank/gateway. The reference key makes a repeated call a no-op.
  const refundReference = `refund:ride:${String(ride._id)}`;
  const refundMethod = 'wallet';
  const gatewayRefundResult = null;

  const walletAdjustment = await applyUserWalletAdjustment({
    userId: ride.userId,
    amount: refundableAmount,
    kind: 'credit',
    title: `Refund for cancelled booking ${String(ride._id).slice(-6)}`,
    referenceKey: refundReference,
    walletField: 'balance',
    provider: 'ride_cancellation_refund',
  });

  // 3. Update ride record
  await Ride.updateOne(
    { _id: ride._id },
    {
      $set: {
        'driverPaymentCollection.status': 'refunded',
        'driverPaymentCollection.refundedAt': new Date(),
        'driverPaymentCollection.refundMethod': refundMethod,
        'driverPaymentCollection.refundAmount': refundableAmount,
      },
    },
  );

  // 4. Real-time socket notification to rider
  const refundMsg = `Refund of ₹${refundableAmount.toFixed(0)} credited to your Buddy Wallet.`;

  emitToRoom(getUserRoom(ride.userId), 'rideRefundProcessed', {
    rideId: String(ride._id),
    amount: refundableAmount,
    refundMethod,
    message: refundMsg,
  });

  return {
    refunded: true,
    amount: refundableAmount,
    refundMethod,
    gatewayRefundResult,
    walletAdjustment,
  };
};

/// A ride cancelled by someone other than the rider (no driver, expiry, admin):
/// the socket reaches an open app, the push reaches a closed one and lands in
/// the app's notification inbox.
const tellRiderRideCancelled = (ride, reason, rideBody, parcelBody) => {
  emitToRoom(getUserRoom(ride.userId), 'rideCancelled', {
    rideId: String(ride._id),
    room: getRideRoom(ride._id),
    reason,
  });
  const parcel = ride.serviceType === 'parcel';
  sendPushNotificationToEntities({
    userIds: [String(ride.userId)],
    title: parcel ? 'Parcel cancelled' : 'Ride cancelled',
    body: parcel ? parcelBody : rideBody,
    data: {
      type: 'ride_cancelled',
      rideId: String(ride._id),
      serviceType: ride.serviceType || 'ride',
    },
  }).catch((error) => console.error('Failed to send rider ride-cancelled push', error));
};

export const autoCancelExpiredOutstationRide = async (rideOrId) => {
  const rideId = rideOrId?._id ? String(rideOrId._id) : String(rideOrId);
  if (!rideId) return;

  const dispatchState = getDispatchState(rideId);
  stopDispatchFlow(rideId, { releaseLease: false });

  const ride = await Ride.findOneAndUpdate(
    {
      _id: rideId,
      status: RIDE_STATUS.SEARCHING,
      driverId: null,
    },
    {
      status: RIDE_STATUS.CANCELLED,
      liveStatus: RIDE_LIVE_STATUS.CANCELLED,
      cancelledBy: 'system',
      cancelReason: 'auto_expired_no_driver_3_hours',
      cancelledAt: new Date(),
    },
    { returnDocument: 'after' },
  );

  if (!ride) return;

  await User.updateOne({ _id: ride.userId, currentRideId: ride._id }, { currentRideId: null });
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);

  if (dispatchState.driverIds?.length) {
    closeDriverRequestWindow(rideId, dispatchState.driverIds);
  }

  tellRiderRideCancelled(ride, 'Booking cancelled as no driver accepted it in time.', 'No driver accepted your outstation booking, so it was cancelled.', 'No driver took your parcel, so it was cancelled.');

  emitToRoom(getRideRoom(ride._id), 'rideRequestClosed', {
    rideId: String(ride._id),
    reason: 'outstation-expired-3-hours',
  });

  emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
  });

  // Automatically refund online payment
  await processRideCancellationRefund(ride).catch((error) => {
    console.error('Failed to process refund on expired outstation ride', error);
  });
};

export const sweepExpiredOutstationRides = async () => {
  try {
    // A scheduled ride parked for the admin waits until 15 minutes after its pickup time (below).
    const leadPickupCutoff = new Date(Date.now() - 15 * 60 * 1000);

    const waiting = await Ride.find({
      status: RIDE_STATUS.SEARCHING,
      driverId: null,
      'adminAssign.required': { $ne: true },
      $or: [
        { serviceType: { $in: ['outstation', 'intercity'] } },
        { intercity: { $exists: true, $ne: null } },
      ],
    }).select('_id createdAt scheduledAt').lean();
    const expiredRides = waiting.filter((ride) => driverSearchExpiresAt(ride) <= Date.now());

    for (const ride of expiredRides) {
      await autoCancelExpiredOutstationRide(ride);
    }

    // Any other scheduled ride still waiting for an admin-assigned driver 15 minutes after its pickup time.
    const staleParked = await Ride.find({
      status: RIDE_STATUS.SEARCHING,
      driverId: null,
      'adminAssign.required': true,
      scheduledAt: { $lte: leadPickupCutoff, $ne: null },
    }).select('_id').lean();
    for (const ride of staleParked) {
      await closeRideAsUnmatched(ride._id, { force: true });
    }
  } catch (error) {
    console.error('Failed to sweep expired outstation rides', error);
  }
};

/// A scheduled ride no gig driver took is parked for the admin instead of being cancelled: it stays
/// SEARCHING and the admin assigns a driver (see assignRideByAdmin). It is only cancelled if still
/// unassigned 15 minutes after its pickup time (sweepExpiredOutstationRides).
const parkScheduledRideForAdmin = async (ride, reason) => {
  const fresh = await Ride.findOneAndUpdate(
    { _id: ride._id, status: RIDE_STATUS.SEARCHING, driverId: null, 'adminAssign.required': { $ne: true } },
    { $set: { 'adminAssign.required': true, 'adminAssign.reason': reason, 'adminAssign.at': new Date() } },
    { new: true },
  );
  if (!fresh) return;
  try {
    const { notifyOwnersSafely } = await import('../../food/orders/services/order.helpers.js');
    await notifyOwnersSafely([{ ownerType: 'ADMIN', ownerId: 'GLOBAL' }], {
      title: 'Scheduled ride needs a driver',
      body: `A scheduled ride for ${new Date(fresh.scheduledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} has no driver. Please assign one.`,
      data: { type: 'scheduled_needs_driver', rideId: String(fresh._id), service: 'taxi' },
    });
  } catch (error) {
    console.error('Failed to notify admin of a ride needing a driver', error);
  }
};

export const closeRideAsUnmatched = async (rideId, { force = false } = {}) => {
  const dispatchState = getDispatchState(rideId);
  if (!force) {
    const pending = await Ride.findOne({ _id: rideId, status: RIDE_STATUS.SEARCHING, driverId: null }).select('scheduledAt').lean();
    if (pending?.scheduledAt) {
      stopDispatchFlow(rideId);
      await parkScheduledRideForAdmin(pending, 'no_gig_driver');
      return;
    }
  }
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, status: RIDE_STATUS.SEARCHING },
    {
      status: RIDE_STATUS.CANCELLED,
      liveStatus: RIDE_LIVE_STATUS.CANCELLED,
      biddingStatus: 'expired',
      cancelReason: 'unmatched',
    },
    { returnDocument: 'after' },
  );

  if (!ride) {
    return;
  }

  // Automatically refund any online payment
  await processRideCancellationRefund(ride).catch((err) => {
    console.error('Failed to process refund on unmatched ride', err);
  });

  if (ride.deliveryId) {
    await Delivery.findByIdAndUpdate(ride.deliveryId, {
      status: ride.status,
      liveStatus: ride.liveStatus,
    });
  }

  await User.updateOne({ _id: ride.userId, currentRideId: ride._id }, { currentRideId: null });
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);

  tellRiderRideCancelled(ride, 'No drivers accepted the ride request', 'No driver accepted your ride, so it was cancelled. Please try again.', 'No driver took your parcel, so it was cancelled. Please try again.');

  emitToRoom(getRideRoom(ride._id), 'rideRequestClosed', {
    rideId: String(ride._id),
    reason: 'unmatched',
  });

  for (const driverId of dispatchState.notifiedDriverIds) {
    emitToDriver(driverId, 'rideRequestClosed', {
      rideId: String(ride._id),
      reason: 'unmatched',
    });
  }

  sendRideOfferClosedPush(dispatchState.notifiedDriverIds, ride._id);

  emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
  });
};

export const cancelRideByAdmin = async (rideId) => {
  stopDispatchFlow(rideId, { releaseLease: false });

  const ride = await Ride.findById(rideId);

  if (!ride) {
    stopDispatchFlow(rideId);
    return null;
  }

  ride.status = RIDE_STATUS.CANCELLED;
  ride.liveStatus = RIDE_LIVE_STATUS.CANCELLED;
  if (ride.bookingMode === 'bidding') {
    ride.biddingStatus = 'cancelled';
  }
  await ride.save();

  // Automatically refund online payment
  await processRideCancellationRefund(ride).catch((err) => {
    console.error('Failed to process refund on admin cancelled ride', err);
  });

  if (ride.deliveryId) {
    await Delivery.findByIdAndUpdate(ride.deliveryId, {
      driverId: ride.driverId || null,
      status: ride.status,
      liveStatus: ride.liveStatus,
    });
  }

  await Promise.all([
    User.updateOne({ _id: ride.userId, currentRideId: ride._id }, { currentRideId: null }),
    ride.driverId ? Driver.findByIdAndUpdate(ride.driverId, { isOnRide: false }) : Promise.resolve(),
  ]);
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);

  tellRiderRideCancelled(ride, 'Ride was deleted by admin', 'Your ride was cancelled by support.', 'Your parcel was cancelled by support.');

  if (ride.driverId) {
    emitToRoom(getDriverRoom(ride.driverId), 'rideRequestClosed', {
      rideId: String(ride._id),
      reason: 'deleted-by-admin',
    });
  }

  emitToRoom(getRideRoom(ride._id), 'rideRequestClosed', {
    rideId: String(ride._id),
    reason: 'deleted-by-admin',
  });

  emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
  });

  stopDispatchFlow(rideId);
  return ride;
};

// Once a driver has accepted (ride or parcel, now or scheduled) the rider can no longer cancel; only searching can be.
const DRIVER_ACCEPTED_MESSAGE = 'A driver has already accepted this ride, so it can no longer be cancelled.';
export const cancelRideByUser = async ({ rideId, userId, reason = '' }) => {
  const dispatchState = getDispatchState(rideId);
  stopDispatchFlow(rideId, { releaseLease: false });

  // Written without a transaction on purpose: this deployment runs a standalone
  // mongod, which rejects them outright ("Transaction numbers are only allowed
  // on a replica set member or mongos"), so the previous version could not
  // cancel a ride at all.
  //
  // The atomicity that matters is that a ride is cancelled exactly once — a
  // second cancel must not settle the fee twice. That is a single-document
  // condition, and a conditional findOneAndUpdate provides it without a
  // transaction: whichever request flips the ride first wins, and every later
  // one finds nothing left to flip.
  const existing = await Ride.findOne({ _id: rideId, userId });

  if (!existing) {
    stopDispatchFlow(rideId);
    return null;
  }

  if (existing.status === RIDE_STATUS.COMPLETED || existing.liveStatus === RIDE_LIVE_STATUS.COMPLETED) {
    stopDispatchFlow(rideId);
    throw new Error('Completed rides cannot be cancelled');
  }

  if (existing.status === RIDE_STATUS.CANCELLED || existing.liveStatus === RIDE_LIVE_STATUS.CANCELLED) {
    stopDispatchFlow(rideId);
    return existing;
  }

  if (hasDriverAccepted(existing)) {
    throw new ApiError(409, DRIVER_ACCEPTED_MESSAGE, { code: 'DRIVER_ALREADY_ACCEPTED' });
  }

  const cancelUpdate = {
    status: RIDE_STATUS.CANCELLED,
    liveStatus: RIDE_LIVE_STATUS.CANCELLED,
    // Who cancelled and why, so admin Trips and the rider's history can show it.
    cancelledBy: 'user',
    cancelReason: String(reason || '').trim().slice(0, 300) || 'Cancelled by user',
    cancelledAt: new Date(),
  };
  if (existing.bookingMode === 'bidding') {
    cancelUpdate.biddingStatus = 'cancelled';
  }

  let ride = await Ride.findOneAndUpdate(
    {
      _id: rideId,
      userId,
      // Same single-document check as the guard above, so a driver accepting at the same instant wins.
      status: RIDE_STATUS.SEARCHING,
      driverId: null,
      liveStatus: { $nin: [RIDE_LIVE_STATUS.CANCELLED, RIDE_LIVE_STATUS.COMPLETED] },
    },
    { $set: cancelUpdate },
    { new: true },
  );

  if (!ride) {
    // Cancelled, completed or accepted between the read above and this write.
    const latest = await Ride.findOne({ _id: rideId, userId });
    if (hasDriverAccepted(latest) && latest.status !== RIDE_STATUS.CANCELLED) {
      throw new ApiError(409, DRIVER_ACCEPTED_MESSAGE, { code: 'DRIVER_ALREADY_ACCEPTED' });
    }
    stopDispatchFlow(rideId);
    return latest;
  }

  // Settled after the flip rather than before it, so the fee can only follow a
  // cancellation that actually took. The wallet adjustments are keyed by a
  // per-ride reference, so a retry cannot double-charge either way.
  let cancellationSettlement = null;
  try {
    cancellationSettlement = await settleUserCancellationFee(ride);
  } catch (error) {
    // A fee that cannot be settled must not leave the rider stuck in a ride
    // they already cancelled.
    console.error('Could not settle the rider cancellation fee', error);
  }

  // Automatically refund any online payment (full fare if no driver, or minus cancellation fee)
  try {
    const feeDeducted = Number(cancellationSettlement?.feeAmount || 0);
    await processRideCancellationRefund(ride, { feeDeducted });
  } catch (err) {
    console.error('Failed to process refund on user cancelled ride', err);
  }

  await Promise.all([
    ride.deliveryId
      ? Delivery.findByIdAndUpdate(ride.deliveryId, {
        driverId: ride.driverId || null,
        status: ride.status,
        liveStatus: ride.liveStatus,
      })
      : Promise.resolve(),
    User.updateOne({ _id: ride.userId, currentRideId: ride._id }, { currentRideId: null }),
    ride.driverId ? Driver.findByIdAndUpdate(ride.driverId, { isOnRide: false }) : Promise.resolve(),
  ]);

  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);

  emitToRoom(getUserRoom(ride.userId), 'rideCancelled', {
    rideId: String(ride._id),
    room: getRideRoom(ride._id),
    reason: 'You cancelled the ride',
  });

  // What the driver is told, with the passenger's reason when one was given.
  const why = String(ride.cancelReason || '').trim();
  const parcel = ride.serviceType === 'parcel' || ride.transportType === 'delivery';
  const what = parcel ? 'parcel' : 'ride';
  const driverMessage = `${parcel ? 'The customer' : 'The passenger'} cancelled this ${what}.${
    why && why !== 'Cancelled by user' ? ` Reason: ${why}` : ''}`;

  if (ride.driverId) {
    emitToRoom(getDriverRoom(ride.driverId), 'rideRequestClosed', {
      rideId: String(ride._id),
      reason: 'user-cancelled',
      message: driverMessage,
      cancelReason: why,
    });

    // A visible push, so a driver whose app is in the background or closed is
    // told too (the socket event only reaches an open app). One push only: a
    // ride taken in advance says when it was for.
    const future = ride.scheduledAt && new Date(ride.scheduledAt).getTime() > Date.now();
    sendPushNotificationToEntities({
      driverIds: [String(ride.driverId)],
      title: `${future ? 'Scheduled ' : ''}${parcel ? 'parcel' : 'ride'} cancelled`.replace(/^./, (c) => c.toUpperCase()),
      body: future
        ? `The ${parcel ? 'customer' : 'rider'} cancelled the ${what} ${scheduleLabel(ride.scheduledAt)}.${why && why !== 'Cancelled by user' ? ` Reason: ${why}` : ''}`
        : driverMessage,
      data: future
        ? { type: 'scheduled_ride_cancelled', scheduledRideId: String(ride._id), cancelReason: why }
        : { type: 'ride_cancelled', rideId: String(ride._id), message: driverMessage, cancelReason: why },
    }).catch((error) => {
      console.error('Failed to send ride-cancelled push notification', error);
    });
  }

  for (const driverId of dispatchState.notifiedDriverIds) {
    emitToDriver(driverId, 'rideRequestClosed', {
      rideId: String(ride._id),
      reason: 'user-cancelled',
      message: 'User cancelled the ride.',
    });
  }

  sendRideOfferClosedPush(dispatchState.notifiedDriverIds, ride._id);

  emitToRoom(getRideRoom(ride._id), 'rideCancelled', {
    rideId: String(ride._id),
    room: getRideRoom(ride._id),
    reason: 'User cancelled the ride',
  });

  emitToRoom(getRideRoom(ride._id), 'rideRequestClosed', {
    rideId: String(ride._id),
    reason: 'user-cancelled',
    message: 'User cancelled the ride.',
  });

  emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
    cancelReason: why,
    message: driverMessage,
  });

  if (cancellationSettlement?.driverWalletResult?.transaction) {
    emitToDriver(ride.driverId, 'driver:wallet:updated', {
      wallet: cancellationSettlement.driverWalletResult.wallet,
      transaction: cancellationSettlement.driverWalletResult.transaction,
      notification: {
        id: `ride-cancel-credit-${String(ride._id)}`,
        title: 'Cancellation fee received',
        body: `Rs ${Number(cancellationSettlement.feeAmount || 0).toFixed(2)} credited for rider cancellation.`,
        sentAt: new Date().toISOString(),
      },
    });
  }

  stopDispatchFlow(rideId);
  return ride;
};

export const cancelScheduledRideByDriver = async ({ rideId, driverId, reason = '' }) => {
  const dispatchState = getDispatchState(rideId);
  stopDispatchFlow(rideId, { releaseLease: false });

  // Written without a transaction on purpose: this deployment runs a standalone
  // mongod, which rejects them outright ("Transaction numbers are only allowed
  // on a replica set member or mongos"), so the previous version could not
  // cancel a ride at all.
  //
  // The atomicity that matters is that a ride is cancelled exactly once — a
  // second cancel must not settle the fee twice. That is a single-document
  // condition, and a conditional findOneAndUpdate provides it without a
  // transaction: whichever request flips the ride first wins, and every later
  // one finds nothing left to flip.
  const existing = await Ride.findOne({ _id: rideId, driverId });

  if (!existing) {
    stopDispatchFlow(rideId);
    return null;
  }

  const scheduledAt = existing?.scheduledAt ? new Date(existing.scheduledAt) : null;
  const isScheduledRide =
    scheduledAt && Number.isFinite(scheduledAt.getTime()) && scheduledAt.getTime() > Date.now();

  if (!isScheduledRide) {
    stopDispatchFlow(rideId);
    throw new Error('Only upcoming scheduled rides can be cancelled by the driver');
  }

  if (existing.status === RIDE_STATUS.COMPLETED || existing.liveStatus === RIDE_LIVE_STATUS.COMPLETED) {
    stopDispatchFlow(rideId);
    throw new Error('Completed rides cannot be cancelled');
  }

  if (existing.status === RIDE_STATUS.CANCELLED || existing.liveStatus === RIDE_LIVE_STATUS.CANCELLED) {
    stopDispatchFlow(rideId);
    return existing;
  }

  // Given back, not cancelled (as on Ola / Uber): the rider keeps the booking
  // and it goes to other drivers - in Scheduled Rides, and as a request near
  // pickup if nobody takes it. This driver is kept out of it from now on.
  const reopenUpdate = {
    driverId: null,
    status: RIDE_STATUS.SEARCHING,
    liveStatus: RIDE_LIVE_STATUS.SEARCHING,
    acceptedAt: null,
    'scheduleReminders.leadSentAt': null,
    'scheduleReminders.dueSentAt': null,
  };

  const ride = await Ride.findOneAndUpdate(
    {
      _id: rideId,
      driverId,
      status: { $in: [RIDE_STATUS.SEARCHING, RIDE_STATUS.ACCEPTED] },
      liveStatus: { $nin: [RIDE_LIVE_STATUS.CANCELLED, RIDE_LIVE_STATUS.COMPLETED, RIDE_LIVE_STATUS.STARTED] },
    },
    { $set: reopenUpdate },
    { new: true },
  );

  if (!ride) {
    stopDispatchFlow(rideId);
    return Ride.findOne({ _id: rideId });
  }

  let cancellationSettlement = null;
  try {
    // The fee is the giving-back driver's, so it is settled against them.
    cancellationSettlement = await settleDriverCancellationFee({ ...ride.toObject(), driverId });
  } catch (error) {
    console.error('Could not settle the driver cancellation fee', error);
  }

  await Driver.findByIdAndUpdate(driverId, { isOnRide: false });
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);
  await Ride.updateOne({ _id: rideId }, {
    $addToSet: { 'dispatchTracking.rejectedDriverIds': String(driverId) },
    // The ride is not cancelled (the passenger keeps it), so the driver's reason is kept as history.
    $push: { driverGiveBacks: { driverId, reason: String(reason || '').trim().slice(0, 300) || 'Given back by driver', at: new Date() } },
  });

  emitToRoom(getDriverRoom(driverId), 'rideRequestClosed', {
    rideId: String(ride._id),
    reason: 'driver-cancelled',
    message: 'Scheduled ride given back.',
  });
  for (const notifiedDriverId of dispatchState.notifiedDriverIds) {
    emitToDriver(notifiedDriverId, 'rideRequestClosed', {
      rideId: String(ride._id),
      reason: 'driver-cancelled',
    });
  }
  emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
  });

  if (cancellationSettlement?.driverWalletResult?.transaction) {
    emitToDriver(driverId, 'driver:wallet:updated', {
      wallet: cancellationSettlement.driverWalletResult.wallet,
      transaction: cancellationSettlement.driverWalletResult.transaction,
      notification: {
        id: `ride-cancel-debit-${String(ride._id)}-${String(driverId)}`,
        title: 'Cancellation fee charged',
        body: `Rs ${Number(cancellationSettlement.feeAmount || 0).toFixed(2)} deducted for giving back a scheduled ride.`,
        sentAt: new Date().toISOString(),
      },
    });
  }

  sendPushNotificationToEntities({
    userIds: [String(ride.userId)],
    title: 'Finding you another driver',
    body: `Your driver had to cancel. Your ride ${scheduleLabel(ride.scheduledAt)} is still booked - we are finding another driver.`,
    // `scheduledRideId`: the rider app opens the ride's details, not tracking.
    data: {
      type: 'scheduled_ride_driver_changed',
      scheduledRideId: String(ride._id),
      serviceType: ride.serviceType || 'ride',
    },
  }).catch((error) => {
    console.error('Failed to send scheduled-ride driver-changed push', error);
  });

  // Back to other drivers: the dispatch timer (or straight away, if pickup is
  // close) and, for a ride still well ahead, the Scheduled Rides notice.
  stopDispatchFlow(rideId);
  const reopened = await Ride.findById(rideId);
  await startDispatchFlow(reopened);
  announceScheduledRide(reopened).catch(() => null);
  return reopened;
};

const scheduleNextAttempt = (rideId, nextAttemptIndex, retryDelayMs) => {
  const timer = setTimeout(() => {
    dispatchAttempt(rideId, nextAttemptIndex).catch((error) => {
      console.error('Dispatch retry failed', error);
    });
  }, retryDelayMs);

  saveDispatchState(rideId, { timer });
};

const getAttemptRadiusMeters = (baseDistanceMeters, attemptIndex) => {
  const safeBaseDistance = Math.max(1000, Number(baseDistanceMeters) || 0);
  const growthMultiplier = Math.min(1 + (Math.max(0, attemptIndex) * 0.5), 3);

  return Math.round(safeBaseDistance * growthMultiplier);
};

const dispatchAttempt = async (rideId, attemptIndex = 0) => {
  const ownsDispatch = await ensureDispatchLease(rideId);
  if (!ownsDispatch) {
    stopDispatchFlow(rideId, { releaseLease: false });
    return;
  }

  const ride = await Ride.findById(rideId).populate('userId', 'name phone countryCode profileImage');

  if (!ride || ride.status !== RIDE_STATUS.SEARCHING) {
    stopDispatchFlow(rideId);
    return;
  }

  try {
    const dispatchState = hydrateDispatchStateFromRide(ride);
    const dispatchConfig = await resolveTransportDispatchConfig({
      bidding: ride.pricingNegotiationMode === 'driver_bid',
    });
    const isOutstationRide = String(ride?.serviceType || '').toLowerCase() === 'intercity'
      || String(ride?.serviceType || '').toLowerCase() === 'outstation'
      || Boolean(ride?.intercity);

    // Allow at least 30 seconds for outstation trips so drivers have enough time to review distance & fare
    if (isOutstationRide && !dispatchConfig.bidding) {
      const outstationWindow = Math.max(30, dispatchConfig.retryWindowSeconds);
      dispatchConfig.retryWindowSeconds = outstationWindow;
      dispatchConfig.retryDelayMs = outstationWindow * 1000;
      dispatchConfig.maxAttempts = Math.max(1, Math.ceil(dispatchConfig.maxSearchSeconds / outstationWindow));
    }

    const baseRadius = getAttemptRadiusMeters(
      dispatchConfig.baseDistanceMeters || dispatchConfig.maxDistanceMeters,
      attemptIndex,
    );
    const radius = isOutstationRide ? Math.max(baseRadius, 25000) : baseRadius;
    const dispatchVehicleTypeIds = getDispatchVehicleTypeIds(ride);
    if (attemptIndex > 0 && dispatchState.driverIds.length) {
      closeDriverRequestWindow(rideId, dispatchState.driverIds);
    }

    const { zone, drivers, searchRadiusMeters } = await matchDispatchDrivers({
      ride,
      radius,
      dispatchVehicleTypeIds,
    });
    const effectiveRadius = Number.isFinite(searchRadiusMeters) && searchRadiusMeters > 0
      ? searchRadiusMeters
      : radius;

    const rejectedDriverIds = new Set(dispatchState.rejectedDriverIds);
    let notifiedDriverIds = new Set(dispatchState.notifiedDriverIds);

    // Eligible drivers: matched online drivers who haven't explicitly rejected the ride
    const eligibleDrivers = drivers.filter((driver) => {
      const driverId = String(driver._id);
      return !rejectedDriverIds.has(driverId);
    });

    // Available drivers in the current wave: haven't been notified yet in this wave
    let availableDrivers = eligibleDrivers.filter((driver) => {
      const driverId = String(driver._id);
      return !notifiedDriverIds.has(driverId);
    });

    let isNewCycle = false;
    // If every eligible driver has been tried in the current wave without accepting or rejecting:
    // start a new wave so the offer circulates / repeats back to them!
    if (availableDrivers.length === 0 && eligibleDrivers.length > 0) {
      isNewCycle = true;
      notifiedDriverIds = new Set();
      const lastDriverId = dispatchState.driverIds?.[0];
      // In one-by-one, cycle by putting the driver who was just notified last at the end of the line
      availableDrivers = eligibleDrivers.slice().sort((a, b) => {
        if (lastDriverId) {
          if (String(a._id) === String(lastDriverId)) return 1;
          if (String(b._id) === String(lastDriverId)) return -1;
        }
        return 0;
      });
    }

    const targetDrivers = dispatchConfig.dispatchType === 'broadcast'
      ? availableDrivers
      : availableDrivers.slice(0, 1);
    const nextNotifiedDriverIds = [
      ...notifiedDriverIds,
      ...targetDrivers.map((driver) => String(driver._id)),
    ];

    saveDispatchState(rideId, {
      radiusIndex: attemptIndex,
      driverIds: targetDrivers.map((driver) => String(driver._id)),
      notifiedDriverIds: nextNotifiedDriverIds,
      timer: null,
    });

    // If re-notifying a driver whose window was just closed in this same attempt,
    // give the mobile app 1.5 seconds to finish its dismiss animation before presenting the fresh offer
    if (
      attemptIndex > 0 &&
      targetDrivers.some((d) => dispatchState.driverIds.includes(String(d._id)))
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    await emitRideRequestToDrivers({
      ride,
      targetDrivers,
      zone,
      effectiveRadius,
      dispatchVehicleTypeIds,
      dispatchConfig,
      attemptIndex,
    });
    await persistDispatchTrackingProgress({
      rideId,
      notifiedDriverIds: targetDrivers.map((driver) => String(driver._id)),
      resetNotified: isNewCycle,
    }).catch(() => null);

    emitToRoom(getUserRoom(ride.userId), 'rideSearchUpdate', {
      rideId: String(ride._id),
      status: ride.status,
      radius: effectiveRadius,
      dispatchType: dispatchConfig.dispatchType,
      attempt: attemptIndex + 1,
      maxAttempts: dispatchConfig.maxAttempts,
      matchedDrivers: targetDrivers.length,
      totalNotifiedDrivers: nextNotifiedDriverIds.length,
    });

    if (attemptIndex >= dispatchConfig.maxAttempts - 1) {
      if (isOutstationRide) {
        // FOR OUTSTATION: Do not cancel the ride after initial search waves!
        // Stop active ringing on driver phones, but leave the ride open in SEARCHING status
        // so drivers can accept it anytime from the Scheduled / Outstation rides tab.
        // It is only auto-cancelled at driverSearchExpiresAt if still unaccepted.
        const timer = setTimeout(() => {
          if (dispatchState.driverIds?.length) {
            closeDriverRequestWindow(rideId, dispatchState.driverIds);
          }
          stopDispatchFlow(rideId, { releaseLease: true });

          emitToRoom(getUserRoom(ride.userId), 'rideSearchUpdate', {
            rideId: String(ride._id),
            status: ride.status,
            searchActive: false,
            isOutstationPending: true,
            message: 'Your outstation booking is active in the scheduled pool. Drivers can accept it from upcoming rides.',
          });
        }, dispatchConfig.retryDelayMs);

        saveDispatchState(rideId, {
          radiusIndex: attemptIndex,
          driverIds: targetDrivers.map((driver) => String(driver._id)),
          notifiedDriverIds: nextNotifiedDriverIds,
          timer,
        });

        // sweepExpiredOutstationRides cancels it when nobody takes it in time.
        return;
      }

      // Final attempt waits one more cycle before the ride is closed as unmatched.
      const timer = setTimeout(() => {
        closeRideAsUnmatched(rideId)
          .catch((error) => console.error('Failed to mark ride unmatched', error))
          .finally(() => stopDispatchFlow(rideId));
      }, dispatchConfig.retryDelayMs);

        saveDispatchState(rideId, {
          radiusIndex: attemptIndex,
          driverIds: targetDrivers.map((driver) => String(driver._id)),
          notifiedDriverIds: nextNotifiedDriverIds,
          timer,
        });

      return;
    }

    scheduleNextAttempt(rideId, attemptIndex + 1, dispatchConfig.retryDelayMs);
  } catch (error) {
    await closeRideAsUnmatched(rideId);
    stopDispatchFlow(rideId);
    throw error;
  }
};

export const startDispatchFlow = async (ride, { forceRestart = false } = {}) => {
  if (!ride?._id) {
    return;
  }

  if (!forceRestart && hasLocalDispatchFlow(ride._id)) {
    return;
  }

  stopDispatchFlow(ride._id, { releaseLease: false });

  const ownsDispatch = await ensureDispatchLease(ride._id);
  if (!ownsDispatch) {
    return;
  }

  const scheduledAt = ride?.scheduledAt ? new Date(ride.scheduledAt) : null;
  const isOutstationRide = String(ride?.serviceType || '').toLowerCase() === 'intercity'
    || String(ride?.serviceType || '').toLowerCase() === 'outstation'
    || Boolean(ride?.intercity);
  const bookingMode = String(ride?.bookingMode || 'normal').trim().toLowerCase();
  // Outstation trips and bidding rides dispatch immediately so drivers get the ride request in real-time.
  // Standard city scheduled rides (e.g. days in advance) wait for their lead window before full dispatch.
  const shouldDispatchImmediately = isOutstationRide || bookingMode === 'bidding';

  // Start searching a lead window before the scheduled pickup, so a captain is lined up ahead of
  // time instead of only when the trip is already due. If the lead window has already passed (a trip
  // booked for 10 minutes out), delayMs goes <= 0 and it dispatches immediately.
  const delayMs = scheduledAt
    ? scheduledAt.getTime() - SCHEDULED_DISPATCH_LEAD_MS - Date.now()
    : 0;

  if (!shouldDispatchImmediately && scheduledAt && Number.isFinite(delayMs) && delayMs > 0) {
    const rideId = String(ride._id);
    const timer = setTimeout(() => {
      scheduledDispatchTimers.delete(rideId);
      dispatchAttempt(ride._id, 0).catch((error) => {
        console.error('Scheduled dispatch failed', error);
      });
    }, delayMs);

    scheduledDispatchTimers.set(rideId, timer);
    return;
  }

  try {
    await dispatchAttempt(ride._id, 0);
  } catch (error) {
    console.error('Initial dispatch attempt failed', error);
  }
};

export const restoreScheduledDispatches = async () => {
  await sweepExpiredOutstationRides().catch(() => null);
  await sweepCodAdvanceRefunds();

  const rides = await Ride.find({
    status: RIDE_STATUS.SEARCHING,
    liveStatus: RIDE_LIVE_STATUS.SEARCHING,
    // Website booking enquiries carry a placeholder pickup point, so dispatching
    // them searches an arbitrary location, finds nobody, and auto-cancels the
    // request before anyone in admin has seen it.
    bookingSource: { $ne: 'website' },
  }).select('_id scheduledAt bookingMode dispatchTracking serviceType intercity');

  for (const ride of rides) {
    if (hasLocalDispatchFlow(ride._id)) {
      continue;
    }

    const isOutstationRide = String(ride?.serviceType || '').toLowerCase() === 'intercity'
      || String(ride?.serviceType || '').toLowerCase() === 'outstation'
      || Boolean(ride?.intercity);

    // If an outstation ride already finished its initial waves, keep it announced in Scheduled Rides
    if (isOutstationRide && ride.dispatchTracking?.notifiedDriverIds?.length) {
      // This loop runs every 30 seconds on every process: remind drivers once per REANNOUNCE_EVERY_MS, not each time.
      const before = new Date(Date.now() - REANNOUNCE_EVERY_MS);
      const due = await Ride.findOneAndUpdate(
        {
          _id: ride._id,
          createdAt: { $lte: before },
          $or: [{ 'dispatchTracking.lastAnnouncedAt': null }, { 'dispatchTracking.lastAnnouncedAt': { $lte: before } }],
        },
        { $set: { 'dispatchTracking.lastAnnouncedAt': new Date() } },
        { returnDocument: 'after' },
      );
      if (due) announceScheduledRide(due).catch(() => null);
      continue;
    }

    await startDispatchFlow(ride);
  }
};

export const startDispatchRecoveryLoop = () => {
  if (dispatchRecoveryTimer) {
    return;
  }

  dispatchRecoveryTimer = setInterval(() => {
    restoreScheduledDispatches().catch((error) => {
      console.error('Dispatch recovery sweep failed', error);
    });
  }, DISPATCH_RECOVERY_INTERVAL_MS);

  dispatchRecoveryTimer.unref?.();
};

export const notifyLateAvailableDriver = async (driverId) => {
  if (!driverId || activeDispatches.size === 0) {
    return;
  }

  const driverKey = String(driverId);
  const lastNotifiedAt = lateDriverNotificationTimestamps.get(driverKey) || 0;
  if (Date.now() - lastNotifiedAt < LATE_DRIVER_NOTIFICATION_COOLDOWN_MS) {
    return;
  }

  if (lateDriverNotificationInflight.has(driverKey)) {
    return lateDriverNotificationInflight.get(driverKey);
  }

  const notifyPromise = (async () => {
    lateDriverNotificationTimestamps.set(driverKey, Date.now());

    const driver = await Driver.findById(driverId)
      .select('_id status availabilityStatus deliveryServices isOnRide selfieCheck lastLocation currentLocation lastLat lastLng vehicleType');

    const hasPosition =
      driver?.lastLocation?.coordinates?.length === 2 || driver?.currentLocation?.coordinates?.length === 2;
    if (
      driver?.status !== 'approved' ||
      driver?.availabilityStatus !== 'online' ||
      !(driver?.deliveryServices || []).includes('taxi') ||
      driver?.isOnRide ||
      driver?.selfieCheck?.required ||
      !hasPosition
    ) {
      return;
    }


    const activeRideIds = Array.from(activeDispatches.keys());

    for (const rideId of activeRideIds) {
      const ride = await Ride.findById(rideId).populate('userId', 'name phone countryCode profileImage');

      if (!ride || ride.status !== RIDE_STATUS.SEARCHING) {
        continue;
      }

      // Per ride, not once for the loop: a ride being bid on runs on the
      // admin's bidding timers rather than the regular ride's.
      const dispatchConfig = await resolveTransportDispatchConfig({
        bidding: ride.pricingNegotiationMode === 'driver_bid',
      });
      const dispatchState = getDispatchState(rideId);

      if (
        dispatchState.notifiedDriverIds.includes(driverKey) ||
        dispatchState.rejectedDriverIds.includes(driverKey)
      ) {
        continue;
      }

      const attemptIndex = Number.isInteger(dispatchState.radiusIndex) ? dispatchState.radiusIndex : 0;
      const radius = getAttemptRadiusMeters(
        dispatchConfig.baseDistanceMeters || dispatchConfig.maxDistanceMeters,
        attemptIndex,
      );
      const dispatchVehicleTypeIds = getDispatchVehicleTypeIds(ride);
      const { zone, drivers, searchRadiusMeters } = await matchDispatchDrivers({
        ride,
        radius,
        dispatchVehicleTypeIds,
      });

      const matchedDriver = drivers.find((item) => String(item._id) === driverKey);
      if (!matchedDriver) {
        continue;
      }

      const effectiveRadius = Number.isFinite(searchRadiusMeters) && searchRadiusMeters > 0
        ? searchRadiusMeters
        : radius;

      const nextNotifiedDriverIds = [...dispatchState.notifiedDriverIds, driverKey];
      const nextDriverIds = dispatchConfig.dispatchType === 'broadcast'
        ? [...new Set([...dispatchState.driverIds, driverKey])]
        : dispatchState.driverIds.length
          ? dispatchState.driverIds
          : [driverKey];

      saveDispatchState(rideId, {
        driverIds: nextDriverIds,
        notifiedDriverIds: nextNotifiedDriverIds,
      });

      await emitRideRequestToDrivers({
        ride,
        targetDrivers: [matchedDriver],
        zone,
        effectiveRadius,
        dispatchVehicleTypeIds,
        dispatchConfig,
        attemptIndex,
      });
    }
  })()
    .finally(() => {
      lateDriverNotificationInflight.delete(driverKey);
    });

  lateDriverNotificationInflight.set(driverKey, notifyPromise);
  return notifyPromise;
};

const scheduleLabel = (date) => {
  const at = new Date(date);
  const day = at.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  const time = at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  return `on ${day}, ${time}`;
};

/// Within this distance of the pickup, drivers hear about a new reservation.
const SCHEDULED_ANNOUNCE_RADIUS_METERS = 15000;

/**
 * Tells nearby drivers of the vehicle type that a ride was booked for later,
 * so they can take it in advance from Scheduled Rides (as on Ola / Uber). It
 * is a notice, not an offer: the ride is offered as a request only shortly
 * before pickup if nobody has taken it. Called once, when the ride is booked.
 */
export const announceScheduledRide = async (ride) => {
  if (!ride?.scheduledAt || !isReservation(ride.scheduledAt) || ride.driverId) {
    return;
  }
  const coords = ride.pickupLocation?.coordinates;
  if (!Array.isArray(coords) || coords.length !== 2) {
    return;
  }

  const { drivers = [] } = await matchDrivers(coords, {
    vehicleTypeId: ride.vehicleTypeId ? String(ride.vehicleTypeId) : undefined,
    serviceType: ride.serviceType || '',
    maxDistance: SCHEDULED_ANNOUNCE_RADIUS_METERS,
    allowCrossZoneFallback: false,
    scheduledAt: ride.scheduledAt || null,
  });
  const driverIds = drivers.map((driver) => String(driver._id || driver.id || '')).filter(Boolean);
  if (driverIds.length === 0) {
    return;
  }

  const kind = ride.serviceType === 'intercity'
    ? 'outstation ride'
    : ride.serviceType === 'hourly_rental' ? 'rental' : 'ride';
  for (const driver of drivers) {
    emitToDriver(driver._id, 'scheduledRideAvailable', {
      rideId: String(ride._id),
      serviceType: ride.serviceType || 'ride',
      scheduledAt: ride.scheduledAt,
      pickupAddress: ride.pickupAddress || '',
      dropAddress: ride.dropAddress || '',
      fare: ride.fare,
      intercity: ride.intercity || null,
    });
  }

  const toPlace = String(ride.dropAddress || '').split(',')[0].trim();
  await sendPushNotificationToEntities({
    driverIds,
    title: `New scheduled ${kind}`,
    body: `Pickup ${scheduleLabel(ride.scheduledAt)}${toPlace ? ` to ${toPlace}` : ''}. Open Scheduled Rides to take it.`,
    // `scheduledRideId`, not `rideId`: the driver app treats a push with a
    // `rideId` as a ride offer.
    // Enough for the rider app to ring and show the trip card while closed.
    data: {
      type: 'scheduled_ride_available',
      scheduledRideId: String(ride._id),
      scheduledAt: new Date(ride.scheduledAt).toISOString(),
      serviceType: ride.serviceType || 'ride',
      pickupAddress: ride.pickupAddress || '',
      dropAddress: ride.dropAddress || '',
      fare: ride.fare ?? '',
    },
  });
};

export const notifyRideAccepted = async (ride) => {
  const state = getDispatchState(ride._id);
  stopDispatchFlow(ride._id);
  await persistDispatchTrackingProgress({ rideId: ride._id, reset: true }).catch(() => null);

  // Once one driver wins the race, the rider is updated and the rest are told to stop.
  const populatedRide = await Ride.findById(ride._id).populate(
    'driverId',
    'name phone profilePhoto vehicleName vehicleType vehicleNumber rating',
  );

  if (!populatedRide) {
    return;
  }

  // Taken in advance: not the rider's live trip yet, so their app is not sent into tracking - they get
  // a "driver assigned" notice, and the trip opens when it is due.
  const reserved = isReservation(populatedRide.scheduledAt);

  if (!reserved) {
  emitToRoom(getUserRoom(populatedRide.userId), 'rideAccepted', {
    rideId: String(populatedRide._id),
    room: getRideRoom(populatedRide._id),
    type: populatedRide.serviceType || 'ride',
    serviceType: populatedRide.serviceType || 'ride',
    status: populatedRide.status,
    liveStatus: populatedRide.liveStatus,
    otp: populatedRide.otp || '',
    vehicleIconType: populatedRide.vehicleIconType || '',
    vehicleIconUrl: populatedRide.vehicleIconUrl || '',
    driver: populatedRide.driverId,
    parcel: populatedRide.parcel || null,
  });

  emitToRoom(getUserRoom(populatedRide.userId), SOCKET_EVENTS.RIDE_STATE, {
    rideId: String(populatedRide._id),
    room: getRideRoom(populatedRide._id),
    type: populatedRide.serviceType || 'ride',
    serviceType: populatedRide.serviceType || 'ride',
    status: populatedRide.status,
    liveStatus: populatedRide.liveStatus,
    fare: populatedRide.fare,
    estimatedDistanceMeters: populatedRide.estimatedDistanceMeters || 0,
    estimatedDurationMinutes: populatedRide.estimatedDurationMinutes || 0,
    paymentMethod: populatedRide.paymentMethod,
    otp: populatedRide.otp || '',
    vehicleIconType: populatedRide.vehicleIconType || '',
    vehicleIconUrl: populatedRide.vehicleIconUrl || '',
    parcel: populatedRide.parcel || null,
    intercity: populatedRide.intercity || null,
    commissionAmount: populatedRide.commissionAmount,
    driverEarnings: populatedRide.driverEarnings,
    pickupLocation: populatedRide.pickupLocation,
    pickupAddress: populatedRide.pickupAddress || '',
    dropLocation: populatedRide.dropLocation,
    dropAddress: populatedRide.dropAddress || '',
    acceptedAt: populatedRide.acceptedAt,
    startedAt: populatedRide.startedAt,
    completedAt: populatedRide.completedAt,
    lastDriverLocation: populatedRide.lastDriverLocation?.coordinates?.length
      ? {
          type: populatedRide.lastDriverLocation.type,
          coordinates: populatedRide.lastDriverLocation.coordinates,
          heading: populatedRide.lastDriverLocation.heading,
          speed: populatedRide.lastDriverLocation.speed,
          updatedAt: populatedRide.lastDriverLocation.updatedAt,
        }
      : null,
    driver: populatedRide.driverId,
  });
  }

  emitToRoom(getRideRoom(populatedRide._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(populatedRide._id),
    status: populatedRide.status,
    liveStatus: populatedRide.liveStatus,
    acceptedAt: populatedRide.acceptedAt,
  });

  emitToRoom(getDriverRoom(populatedRide.driverId._id), 'rideAccepted', {
    rideId: String(populatedRide._id),
    room: getRideRoom(populatedRide._id),
    status: populatedRide.status,
    liveStatus: populatedRide.liveStatus,
    acceptedAt: populatedRide.acceptedAt,
  });

  emitToRoom(getRideRoom(populatedRide._id), 'rideRequestClosed', {
    rideId: String(populatedRide._id),
        acceptedDriverId: String(populatedRide.driverId._id),
        notifiedDriverIds: state.notifiedDriverIds,
        reason: 'accepted-by-another-driver',
  });

  for (const driverId of state.notifiedDriverIds) {
    emitToDriver(driverId, 'rideRequestClosed', {
      rideId: String(populatedRide._id),
      acceptedDriverId: String(populatedRide.driverId._id),
      reason: 'accepted-by-another-driver',
    });
  }

  const driverName = populatedRide.driverId?.name || '';
  sendPushNotificationToEntities({
    userIds: [String(populatedRide.userId)],
    ...(reserved
      ? {
          title: 'Driver assigned',
          body: `${driverName || 'A driver'} will pick you up ${scheduleLabel(populatedRide.scheduledAt)}.`,
          // `scheduledRideId`, not `rideId`: the rider app opens a push with a `rideId` as the live trip.
          data: {
            type: 'scheduled_ride_assigned',
            scheduledRideId: String(populatedRide._id),
            serviceType: populatedRide.serviceType || 'ride',
          },
        }
      : {
          title: 'Ride accepted',
          body: driverName ? `${driverName} accepted your request.` : 'A driver accepted your request.',
          data: {
            type: 'ride_accepted',
            rideId: String(populatedRide._id),
            serviceType: populatedRide.serviceType || 'ride',
            driverId: String(populatedRide.driverId?._id || ''),
          },
        }),
  }).catch((error) => {
    console.error('Failed to send user ride-accepted push notification', error);
  });
};

export const notifyRideBidUpdated = async ({ ride, bid }) => {
  const safeRide = ride?._id ? ride : await Ride.findById(ride?.rideId || ride);

  if (!safeRide) {
    return;
  }

  const payload = {
    rideId: String(safeRide._id),
    bookingMode: safeRide.bookingMode || 'normal',
    pricingNegotiationMode: safeRide.pricingNegotiationMode || 'none',
    biddingStatus: safeRide.biddingStatus || 'none',
    fare: Number(safeRide.fare || 0),
    baseFare: Number(safeRide.baseFare || safeRide.fare || 0),
    bidFloorFare: Number(safeRide.bidFloorFare ?? safeRide.baseFare ?? safeRide.fare ?? 0),
    userMaxBidFare: Number(safeRide.userMaxBidFare || safeRide.fare || 0),
    bidCeilingMaxFare: Number(safeRide.bidCeilingMaxFare || safeRide.userMaxBidFare || safeRide.fare || 0),
    bidStepAmount: Number(safeRide.bidStepAmount || 10),
    fareIncreaseWaitMinutes: Number(safeRide.fareIncreaseWaitMinutes || 0),
    nextFareIncreaseAt: safeRide.nextFareIncreaseAt || null,
    bid,
  };

  emitToRoom(getUserRoom(safeRide.userId), 'rideBidUpdated', payload);
  emitToRoom(getRideRoom(safeRide._id), 'rideBidUpdated', payload);
};

export const notifyRideBiddingUpdated = async (ride) => {
  const safeRide = ride?._id ? ride : await Ride.findById(ride);

  if (!safeRide) {
    return;
  }

  const payload = {
    rideId: String(safeRide._id),
    bookingMode: safeRide.bookingMode || 'normal',
    pricingNegotiationMode: safeRide.pricingNegotiationMode || 'none',
    biddingStatus: safeRide.biddingStatus || 'none',
    fare: Number(safeRide.fare || 0),
    baseFare: Number(safeRide.baseFare || safeRide.fare || 0),
    bidFloorFare: Number(safeRide.bidFloorFare ?? safeRide.baseFare ?? safeRide.fare ?? 0),
    userMaxBidFare: Number(safeRide.userMaxBidFare || safeRide.fare || 0),
    bidCeilingMaxFare: Number(safeRide.bidCeilingMaxFare || safeRide.userMaxBidFare || safeRide.fare || 0),
    bidStepAmount: Number(safeRide.bidStepAmount || 10),
    fareIncreaseWaitMinutes: Number(safeRide.fareIncreaseWaitMinutes || 0),
    nextFareIncreaseAt: safeRide.nextFareIncreaseAt || null,
  };

  emitToRoom(getUserRoom(safeRide.userId), 'rideBiddingUpdated', payload);
  emitToRoom(getRideRoom(safeRide._id), 'rideBiddingUpdated', payload);

  const dispatchState = getDispatchState(safeRide._id);
  for (const driverId of dispatchState.notifiedDriverIds) {
    emitToDriver(driverId, 'rideBiddingUpdated', payload);
  }
};
