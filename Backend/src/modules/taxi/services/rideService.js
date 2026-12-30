import mongoose from 'mongoose';
import { ownPhotoUrl } from '../../../services/localUpload.service.js';
import { expandRiderVehicleKeys } from '../shared/vehicleClasses.js';
import { ApiError } from '../../../utils/ApiError.js';
import { getOrLoadCachedValue } from '../shared/cache.js';
import { normalizePoint, toPoint } from '../../../utils/geo.js';
import { RIDE_LIVE_STATUS, RIDE_STATUS } from '../constants/index.js';
import { AdminBusinessSetting } from '../admin/models/AdminBusinessSetting.js';
import { SetPrice } from '../admin/models/SetPrice.js';
import { Vehicle } from '../admin/models/Vehicle.js';
import { Driver } from '../driver/models/Driver.js';
import { WalletTransaction } from '../driver/models/WalletTransaction.js';
import { incrementDriverTodaySummaryForCompletedRide } from '../driver/services/driverTodaySummaryService.js';
import { applyDriverWalletAdjustment, ensureDriverWalletCanAcceptRide, settleCompletedRideWallet } from '../driver/services/walletService.js';
import { sendRideInvoiceEmail } from './invoiceService.js';
import { sendPushNotificationToEntities } from './pushNotificationService.js';
import { Delivery } from '../user/models/Delivery.js';
import { RideBid } from '../user/models/RideBid.js';
import { Ride } from '../user/models/Ride.js';
import { User } from '../user/models/User.js';
import { UserWallet } from '../user/models/UserWallet.js';
import { applyPromoToRideInTransaction } from './promoService.js';
import { ABSOLUTE_MAX_MULTIPLIER, getSurgeAt, getSurgeProfiles, surgeForVehicle } from './surgeService.js';
import { classifyTrip } from './tripCategoryService.js';
import { getTipSettings } from './appSettingsService.js';
import { getBidRideSettings } from './transportSettingsService.js';
import { resolveBiddingPolicy } from './biddingPolicyService.js';
import { resolveRideRoute } from './routeService.js';
import { computeOutstationFare, isRoundTripType } from './outstationFareService.js';
import { driverRideFilter, driverTakesRide } from '../shared/driverRideFilters.js';
import { applyRideMembership, creditRideMembership } from './rideMembership.js';
import { hasCod, isFareAwaitingPayment, serializeCod, rideAmountDue } from './codAdvance.js';

export const hasDriverAccepted = (ride) =>
  Boolean(ride?.driverId) || [RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONGOING].includes(ride?.status);

const clearUserActiveRideIfPresent = async (user) => {
  if (!user?.currentRideId) {
    return;
  }

  const activeRide = await Ride.findById(user.currentRideId);

  if (!activeRide) {
    user.currentRideId = null;
    await user.save();
    return;
  }

  // A reservation (booked ahead, not yet due) is kept: it is only unlinked, and becomes the current
  // ride again when it is due.
  if ([RIDE_STATUS.COMPLETED, RIDE_STATUS.CANCELLED].includes(activeRide.status) || isReservation(activeRide.scheduledAt)) {
    user.currentRideId = null;
    await user.save();
    return;
  }

  // Booking another ride must not be a way round the no-cancel rule: with a driver on it, the rider finishes it first.
  // shortcut: a ride older than 24h is treated as stuck and may be replaced; admin can cancel real ones from Trips.
  const since = new Date(activeRide.scheduledAt || activeRide.createdAt || 0).getTime();
  if (hasDriverAccepted(activeRide) && Date.now() - since < 24 * 60 * 60 * 1000) {
    throw new ApiError(409, 'You already have a ride with a driver. Please complete it before booking another.', {
      code: 'ACTIVE_RIDE_EXISTS',
      rideId: String(activeRide._id),
    });
  }

  activeRide.status = RIDE_STATUS.CANCELLED;
  activeRide.liveStatus = RIDE_LIVE_STATUS.CANCELLED;
  await activeRide.save();
  await syncDeliveryWithRide(activeRide);

  await Promise.all([
    activeRide.driverId ? Driver.findByIdAndUpdate(activeRide.driverId, { isOnRide: false }) : Promise.resolve(),
    User.findByIdAndUpdate(activeRide.userId, { currentRideId: null }),
  ]);

  user.currentRideId = null;
};

export const clearDriverActiveRideIfStale = async (driverOrId) => {
  const driver =
    typeof driverOrId === 'object' && driverOrId?._id
      ? driverOrId
      : await Driver.findById(driverOrId);

  if (!driver?.isOnRide) {
    return driver;
  }

  const activeRide = await Ride.findOne({
    driverId: driver._id,
    status: { $in: activeRideStatuses },
  }).select('_id status liveStatus');

  if (activeRide) {
    return driver;
  }

  driver.isOnRide = false;
  await driver.save();

  return driver;
};

const normalizeRidePaymentMethod = (paymentMethod) => (
  !paymentMethod || String(paymentMethod).trim().toLowerCase() === 'cash' ? 'cash' : 'online'
);

const normalizeServiceType = (serviceType) => {
  const normalized = String(serviceType || 'ride').trim().toLowerCase();
  if (normalized === 'outstation' || normalized === 'intercity') return 'intercity';
  if (normalized === 'parcel') return 'parcel';
  return 'ride';
};

const ensureUserWallet = async (userId) => {
  if (!userId) {
    return;
  }

  await UserWallet.updateOne(
    { userId },
    { $setOnInsert: { userId, balance: 0, refundWallet: 0, transactions: [] } },
    { upsert: true },
  );
};







const normalizeAddress = (value = '') => String(value || '').trim();
const generateRideOtp = () => String(Math.floor(1000 + Math.random() * 9000));

/// The rider's ride OTP: the same four digits for every trip they take.
///
/// Kept on the account and resolved once. A rider who already has rides keeps
/// the code from their most recent one, so a code a driver has already been
/// given does not change underneath them.
const resolveRiderOtp = async (user) => {
  if (/^\d{4}$/.test(String(user.rideOtp || ''))) {
    return String(user.rideOtp);
  }

  const previous = await Ride.findOne({ userId: user._id, otp: /^\d{4}$/ })
    .sort({ createdAt: -1 })
    .select('otp')
    .lean();

  const otp = previous?.otp || generateRideOtp();
  user.rideOtp = otp;
  await User.updateOne({ _id: user._id }, { $set: { rideOtp: otp } });
  return otp;
};
const DEFAULT_BID_STEP_AMOUNT = 10;
const DEFAULT_MAX_BID_STEPS = 5;

/// Sender photos: at most two, each a plain URL. Anything else is dropped
/// rather than stored, so a malformed client cannot push arbitrary payloads
/// into the ride document.
const normalizeParcelPhotos = (value) => {
  if (!Array.isArray(value)) return [];

  return value
    .map((entry) => String(entry || '').trim())
    .filter((entry) => entry.length > 0 && entry.length <= 2048)
    .slice(0, 2);
};

/// Sender's voice note: only a URL our own upload route issued (an .m4a
/// under /uploads/) and a 1-30 s length; anything else is dropped.
const normalizeParcelVoiceNote = (value) => {
  const url = String(value?.url || '').trim();
  if (!url || url.length > 2048 || !/\/uploads\/.+\.m4a$/i.test(url)) {
    return { url: '', durationSec: 0 };
  }
  const sec = Math.round(Number(value?.durationSec) || 0);
  return { url, durationSec: Math.min(30, Math.max(1, sec)) };
};

/// Carries a stored proof forward unchanged. Only ever reads what the driver
/// endpoint already wrote - never rider input.
const normalizeParcelProof = (proof = {}) => ({
  url: String(proof?.url || '').trim(),
  at: proof?.at || null,
});

const normalizeParcelPickupStops = (stops = []) => {
  const list = Array.isArray(stops) ? stops.filter(Boolean).slice(0, 3) : [];
  return list.map((stop, index) => ({
    stopIndex: Number.isFinite(Number(stop?.stopIndex)) ? Number(stop.stopIndex) : index,
    address: String(stop?.address || '').trim(),
    location: {
      type: 'Point',
      coordinates: Array.isArray(stop?.location?.coordinates)
        ? stop.location.coordinates.map(Number)
        : [Number(stop?.lng || 0), Number(stop?.lat || 0)],
    },
    contactName: String(stop?.contactName || '').trim(),
    contactMobile: String(stop?.contactMobile || '').trim(),
    instructions: String(stop?.instructions || '').trim().slice(0, 500),
    photos: (Array.isArray(stop?.photos) ? stop.photos : [])
      .map((u) => String(u || '').trim())
      .filter(Boolean)
      .slice(0, 3),
    addressPhoto: ownPhotoUrl(stop?.addressPhoto),
    otp: /^\d{4}$/.test(String(stop?.otp || '')) ? String(stop.otp) : generateRideOtp(),
    otpVerifiedAt: stop?.otpVerifiedAt || null,
    arrivedAt: stop?.arrivedAt || null,
    pickedUpAt: stop?.pickedUpAt || null,
    pickupProof: {
      url: String(stop?.pickupProof?.url || '').trim(),
      at: stop?.pickupProof?.at || null,
    },
    status: ['pending', 'arrived', 'picked_up'].includes(String(stop?.status || ''))
      ? String(stop.status)
      : 'pending',
  }));
};

export const normalizeParcelPayload = (parcel = {}) => ({
  category: String(parcel.category || '').trim(),
  weight: String(parcel.weight || '').trim(),
  description: String(parcel.description || '').trim(),
  deliveryCategory: String(parcel.deliveryCategory || parcel.delivery_category || '').trim().toLowerCase(),
  goodsTypeFor: String(parcel.goodsTypeFor || parcel.goods_type_for || '').trim(),
  deliveryScope: String(parcel.deliveryScope || (parcel.isOutstation ? 'outstation' : 'city')).trim().toLowerCase() === 'outstation'
    ? 'outstation'
    : 'city',
  isOutstation: Boolean(parcel.isOutstation || String(parcel.deliveryScope || '').trim().toLowerCase() === 'outstation'),
  senderName: String(parcel.senderName || '').trim(),
  senderMobile: String(parcel.senderMobile || '').trim(),
  receiverName: String(parcel.receiverName || '').trim(),
  receiverMobile: String(parcel.receiverMobile || '').trim(),
  pickupAddressPhoto: ownPhotoUrl(parcel.pickupAddressPhoto),
  dropAddressPhoto: ownPhotoUrl(parcel.dropAddressPhoto),
  photos: normalizeParcelPhotos(parcel.photos),
  voiceNote: normalizeParcelVoiceNote(parcel.voiceNote),
  cashPayer: String(parcel.cashPayer || '').trim().toLowerCase() === 'receiver' ? 'receiver' : 'sender',
  instructions: String(parcel.instructions || parcel.specialInstructions || '').trim().slice(0, 500),
  ...(Array.isArray(parcel.pickupStops) && parcel.pickupStops.length > 0
    ? { pickupStops: normalizeParcelPickupStops(parcel.pickupStops) }
    : {}),
});

const normalizeIntercityPayload = (intercity = {}) => ({
  bookingId: String(intercity.bookingId || '').trim(),
  fromCity: String(intercity.fromCity || '').trim(),
  toCity: String(intercity.toCity || '').trim(),
  tripType: String(intercity.tripType || '').trim(),
  travelDate: String(intercity.travelDate || intercity.date || '').trim(),
  // The rider's return date/time for a round trip (the client's ISO string); blank for one way.
  returnDate: String(intercity.returnDate || intercity.returnAt || '').trim(),
  passengers: Math.max(Number(intercity.passengers || 1), 1),
  distance: Math.max(Number(intercity.distance || 0), 0),
  vehicleName: String(intercity.vehicleName || '').trim(),
});

const normalizeScheduledAt = (value) => {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export const DRIVER_SCHEDULE_LOCK_WINDOW_MS = 30 * 60 * 1000;
/// How long before pickup an accepted scheduled ride becomes the driver's active trip (and they get
/// the "head out now" reminder). Same as the window in which they stop being offered other rides.
export const SCHEDULED_RIDE_ACTIVE_LEAD_MS = DRIVER_SCHEDULE_LOCK_WINDOW_MS;
/// Booking window for "ride later". A time closer than SCHEDULE_NOW_TOLERANCE_MS (clock skew or a slow
/// tap on "now") is booked as a ride now; anything else under the minimum is refused.
export const SCHEDULE_MIN_LEAD_MS = 15 * 60 * 1000;
const SCHEDULE_NOW_TOLERANCE_MS = 5 * 60 * 1000;
export const SCHEDULE_MAX_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;

/// A ride further out than the active lead is a reservation, not the rider's current trip: it does not
/// take their active-ride slot until it is due, so they can keep booking and a new booking never
/// cancels it.
export const isReservation = (scheduledAt, now = Date.now()) => {
  const time = scheduledAt ? new Date(scheduledAt).getTime() : NaN;
  return Number.isFinite(time) && time - now > SCHEDULED_RIDE_ACTIVE_LEAD_MS;
};
const DRIVER_SCHEDULE_MIN_DURATION_MINUTES = 30;
const DRIVER_SCHEDULE_TURNOVER_BUFFER_MS = 15 * 60 * 1000;

const getScheduledRideTimestamp = (ride = {}) => {
  const scheduledAt = ride?.scheduledAt ? new Date(ride.scheduledAt) : null;
  const time = scheduledAt?.getTime?.() || NaN;
  return Number.isFinite(time) ? time : NaN;
};

export const isRideScheduledForFuture = (ride = {}, referenceTime = new Date()) => {
  const scheduledTime = getScheduledRideTimestamp(ride);
  return Number.isFinite(scheduledTime) && scheduledTime > new Date(referenceTime).getTime();
};

const getScheduledRideCommitmentWindow = (ride = {}) => {
  const scheduledTime = getScheduledRideTimestamp(ride);

  if (!Number.isFinite(scheduledTime)) {
    return null;
  }

  const durationMinutes = Math.max(
    DRIVER_SCHEDULE_MIN_DURATION_MINUTES,
    Number(ride?.estimatedDurationMinutes || 0),
  );

  return {
    startTime: scheduledTime - DRIVER_SCHEDULE_LOCK_WINDOW_MS,
    endTime:
      scheduledTime +
      (durationMinutes * 60 * 1000) +
      DRIVER_SCHEDULE_TURNOVER_BUFFER_MS,
  };
};

const doRideCommitmentWindowsOverlap = (firstWindow, secondWindow) => (
  Boolean(firstWindow)
  && Boolean(secondWindow)
  && firstWindow.startTime < secondWindow.endTime
  && secondWindow.startTime < firstWindow.endTime
);

export const findDriverConflictingScheduledRide = async ({
  driverId,
  ride,
  excludeRideId = null,
  session = null,
} = {}) => {
  const normalizedDriverId = String(driverId || '').trim();
  const targetWindow = getScheduledRideCommitmentWindow(ride);

  if (!normalizedDriverId || !targetWindow) {
    return null;
  }

  const query = {
    driverId: normalizedDriverId,
    scheduledAt: { $ne: null },
    status: { $in: [RIDE_STATUS.SEARCHING, RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONGOING] },
    liveStatus: { $nin: [RIDE_LIVE_STATUS.CANCELLED, RIDE_LIVE_STATUS.COMPLETED] },
  };

  if (excludeRideId) {
    query._id = { $ne: excludeRideId };
  }

  const ridesQuery = Ride.find(query)
    .select('_id scheduledAt estimatedDurationMinutes status liveStatus')
    .sort({ scheduledAt: 1 })
    .lean();

  if (session) {
    ridesQuery.session(session);
  }

  const rides = await ridesQuery;

  return rides.find((candidateRide) =>
    doRideCommitmentWindowsOverlap(
      targetWindow,
      getScheduledRideCommitmentWindow(candidateRide),
    )) || null;
};

export const getDriverIdsBlockedByUpcomingScheduledRides = async (
  driverIds = [],
  { referenceTime = new Date(), lockWindowMs = DRIVER_SCHEDULE_LOCK_WINDOW_MS, session = null } = {},
) => {
  const normalizedDriverIds = [...new Set((Array.isArray(driverIds) ? driverIds : [driverIds])
    .map((id) => String(id || '').trim())
    .filter(Boolean))];

  if (normalizedDriverIds.length === 0) {
    return new Set();
  }

  const windowStart = new Date(referenceTime);
  const windowEnd = new Date(windowStart.getTime() + Math.max(0, Number(lockWindowMs) || 0));
  const query = {
    driverId: { $in: normalizedDriverIds },
    scheduledAt: {
      $ne: null,
      $gte: windowStart,
      $lte: windowEnd,
    },
    status: { $in: [RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONGOING] },
    liveStatus: { $nin: [RIDE_LIVE_STATUS.CANCELLED, RIDE_LIVE_STATUS.COMPLETED] },
  };

  const ridesQuery = Ride.find(query).select('driverId').lean();
  if (session) {
    ridesQuery.session(session);
  }

  const rides = await ridesQuery;
  return new Set(
    rides
      .map((ride) => String(ride?.driverId || '').trim())
      .filter(Boolean),
  );
};

const normalizeVehicleTypeIds = (vehicleTypeIds = [], vehicleTypeId = null) => {
  const values = Array.isArray(vehicleTypeIds) ? vehicleTypeIds : [vehicleTypeIds];

  if (vehicleTypeId) {
    values.push(vehicleTypeId);
  }

  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
};

const normalizeVehicleKey = (value = '') => String(value || '').trim().toLowerCase();

const normalizeVehicleKeys = (vehicles = []) => {
  const keys = vehicles.flatMap((vehicle) => [
    vehicle?.name,
    vehicle?.vehicle_type,
    vehicle?.icon_types,
    String(vehicle?.name || '').replace(/\s+/g, '_'),
    String(vehicle?.icon_types || '').replace(/\s+/g, '_'),
  ]);

  return [...new Set(keys.map(normalizeVehicleKey).filter(Boolean))];
};

const normalizeBidStepAmount = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount) : DEFAULT_BID_STEP_AMOUNT;
};

const clampPercentage = (value, fallback = 0) => {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return fallback;
  }

  return Math.max(0, Math.min(100, numericValue));
};

const toPositiveNumber = (value, fallback) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) && numericValue > 0 ? numericValue : fallback;
};

const alignBidAmountToStep = ({ baseFare, amount, bidStepAmount, direction = 'up' }) => {
  const safeBaseFare = Math.max(0, Math.round(Number(baseFare || 0)));
  const safeStep = normalizeBidStepAmount(bidStepAmount);
  const safeAmount = Math.max(0, Math.round(Number(amount || 0)));
  const delta = safeAmount - safeBaseFare;

  if (delta === 0) {
    return safeBaseFare;
  }

  const absoluteDelta = Math.abs(delta);
  const rawSteps = absoluteDelta / safeStep;
  const normalizedSteps = direction === 'down'
    ? Math.floor(rawSteps)
    : direction === 'nearest'
      ? Math.round(rawSteps)
      : Math.ceil(rawSteps);

  const signedDelta = Math.sign(delta) * Math.max(0, normalizedSteps) * safeStep;
  return Math.max(0, safeBaseFare + signedDelta);
};

const resolveBidRideRange = ({ baseFare, bidStepAmount, settings = {} }) => {
  const safeBaseFare = Math.max(0, Math.round(Number(baseFare || 0)));
  const safeStep = normalizeBidStepAmount(bidStepAmount);
  const driverLowPercentage = clampPercentage(settings?.bidding_low_percentage, 10);
  const driverHighPercentage = clampPercentage(settings?.bidding_high_percentage, 20);
  const userLowPercentage = clampPercentage(settings?.user_bidding_low_percentage, 10);
  const userHighPercentage = clampPercentage(settings?.user_bidding_high_percentage, 20);

  const normalizedUserLowPercentage = Math.min(userLowPercentage, userHighPercentage);
  const normalizedUserHighPercentage = Math.max(userLowPercentage, userHighPercentage);
  const normalizedDriverLowPercentage = Math.min(driverLowPercentage, driverHighPercentage);
  const normalizedDriverHighPercentage = Math.max(driverLowPercentage, driverHighPercentage);

  const driverBidFloorFare = alignBidAmountToStep({
    baseFare: safeBaseFare,
    amount: safeBaseFare * (1 - (normalizedDriverLowPercentage / 100)),
    bidStepAmount: safeStep,
    direction: 'down',
  });
  const driverBidCeilingFare = alignBidAmountToStep({
    baseFare: safeBaseFare,
    amount: safeBaseFare * (1 + (normalizedDriverHighPercentage / 100)),
    bidStepAmount: safeStep,
    direction: 'up',
  });
  const userBidFloorFare = alignBidAmountToStep({
    baseFare: safeBaseFare,
    amount: safeBaseFare * (1 + (normalizedUserLowPercentage / 100)),
    bidStepAmount: safeStep,
    direction: 'up',
  });
  const userBidCeilingFare = alignBidAmountToStep({
    baseFare: safeBaseFare,
    amount: safeBaseFare * (1 + (normalizedUserHighPercentage / 100)),
    bidStepAmount: safeStep,
    direction: 'up',
  });

  return {
    safeBaseFare,
    safeStep,
    driverBidFloorFare: Math.min(driverBidFloorFare, safeBaseFare),
    driverBidCeilingFare: Math.max(driverBidCeilingFare, safeBaseFare),
    userBidFloorFare: Math.max(userBidFloorFare, safeBaseFare),
    userBidCeilingFare: Math.max(userBidCeilingFare, safeBaseFare),
  };
};

const clampBidAmountWithinRange = ({ amount, minFare, maxFare, baseFare, bidStepAmount }) => {
  const safeBaseFare = Math.max(0, Math.round(Number(baseFare || 0)));
  const safeMinFare = Math.max(0, Math.round(Number(minFare ?? safeBaseFare)));
  const safeMaxFare = Math.max(safeMinFare, Math.round(Number(maxFare ?? safeMinFare)));
  const safeRequestedFare = Number.isFinite(Number(amount))
    ? Math.round(Number(amount))
    : safeMinFare;
  const clampedFare = Math.min(safeMaxFare, Math.max(safeMinFare, safeRequestedFare));

  return alignBidAmountToStep({
    baseFare: safeBaseFare,
    amount: clampedFare,
    bidStepAmount,
    direction: 'nearest',
  });
};

const normalizeRideBidAmount = ({ ride, bidFare }) => {
  const safeBidFare = Math.round(Number(bidFare || 0));
  const baseFare = Math.max(0, Math.round(Number(ride?.baseFare || ride?.fare || 0)));
  const bidStepAmount = normalizeBidStepAmount(ride?.bidStepAmount);
  const bidFloorFare = Math.max(0, Math.round(Number(ride?.bidFloorFare ?? baseFare)));
  const userMaxBidFare = Math.max(bidFloorFare, Math.round(Number(ride?.userMaxBidFare || baseFare)));

  if (!Number.isFinite(safeBidFare) || safeBidFare < bidFloorFare) {
    throw new ApiError(400, 'Bid fare is below the minimum allowed floor');
  }

  if (safeBidFare > userMaxBidFare) {
    throw new ApiError(400, 'Bid fare exceeds rider ceiling');
  }

  const delta = safeBidFare - baseFare;
  if (Math.abs(delta) % bidStepAmount !== 0) {
    throw new ApiError(400, `Bid fare must increase in Rs ${bidStepAmount} steps`);
  }

  return {
    bidFare: safeBidFare,
    incrementAmount: delta,
  };
};

const serializeRideBid = (bid) => ({
  id: String(bid._id),
  rideId: String(bid.rideId?._id || bid.rideId),
  driverId: String(bid.driverId?._id || bid.driverId),
  bidFare: Number(bid.bidFare || 0),
  incrementAmount: Number(bid.incrementAmount || 0),
  status: String(bid.status || 'pending'),
  createdAt: bid.createdAt || null,
  updatedAt: bid.updatedAt || null,
  driver: bid.driverId && typeof bid.driverId === 'object'
    ? {
        id: String(bid.driverId._id),
        name: bid.driverId.name || '',
        phone: bid.driverId.phone || '',
        profileImage: bid.driverId.profileImage || '',
        vehicleType: bid.driverId.vehicleType || '',
        vehicleNumber: bid.driverId.vehicleNumber || '',
        vehicleColor: bid.driverId.vehicleColor || '',
        vehicleMake: bid.driverId.vehicleMake || '',
        vehicleModel: bid.driverId.vehicleModel || '',
        rating: bid.driverId.rating || '',
      }
    : null,
});

export const normalizeAllowedRidePaymentMethods = (paymentTypes = []) => {
  const rawItems = Array.isArray(paymentTypes)
    ? paymentTypes
    : typeof paymentTypes === 'string'
      ? paymentTypes.split(',')
      : [];

  const normalized = rawItems
    .map((item) => String(item || '').trim().toLowerCase())
    .filter(Boolean)
    .map((item) => (item === 'cash' ? 'cash' : item === 'online' || item === 'wallet' ? 'online' : null))
    .filter(Boolean);

  const unique = [...new Set(normalized)];
  return unique.length ? unique : ['cash', 'online'];
};

const SET_PRICE_CACHE_TTL_MS = 30_000;

export const resolveSetPriceForRide = async ({ zoneId = null, serviceLocationId = null, transportType = 'taxi', vehicleTypeId = null }) => {
  if (!vehicleTypeId) {
    return null;
  }

  const normalizedTransportType = String(transportType || 'taxi').trim().toLowerCase() || 'taxi';
  const filters = [
    ...(zoneId
      ? [
          {
            vehicle_type: vehicleTypeId,
            active: 1,
            status: 'active',
            zone_id: zoneId,
            transport_type: normalizedTransportType,
          },
          {
            vehicle_type: vehicleTypeId,
            active: 1,
            status: 'active',
            zone_id: zoneId,
            transport_type: 'both',
          },
        ]
      : []),
    ...(serviceLocationId
      ? [
          {
            vehicle_type: vehicleTypeId,
            active: 1,
            status: 'active',
            zone_id: null,
            service_location_id: serviceLocationId,
            transport_type: normalizedTransportType,
          },
          {
            vehicle_type: vehicleTypeId,
            active: 1,
            status: 'active',
            zone_id: null,
            service_location_id: serviceLocationId,
            transport_type: 'both',
          },
        ]
      : []),
    // "All Zones" price (no zone, no service location): before any other zone's row.
    ...[normalizedTransportType, 'both'].map((type) => ({
      vehicle_type: vehicleTypeId,
      active: 1,
      status: 'active',
      zone_id: null,
      service_location_id: null,
      transport_type: type,
    })),
    // Last resort when there is no "All Zones" price either: any price of this vehicle.
    {
      vehicle_type: vehicleTypeId,
      active: 1,
      status: 'active',
      transport_type: normalizedTransportType,
    },
    {
      vehicle_type: vehicleTypeId,
      active: 1,
      status: 'active',
      transport_type: 'both',
    },
  ];

  const cacheKey = [
    'cache:set_price',
    String(zoneId || 'none'),
    String(serviceLocationId || 'none'),
    normalizedTransportType,
    String(vehicleTypeId),
  ].join(':');

  return getOrLoadCachedValue(
    cacheKey,
    {
      ttlMs: SET_PRICE_CACHE_TTL_MS,
      load: async () => {
        for (const filter of filters) {
          const match = await SetPrice.findOne(filter).sort({ updatedAt: -1, createdAt: -1 }).lean();
          if (match) {
            return match;
          }
        }

        // The admin sets outstation rates on the vehicle's 'taxi' price row; the apps book them as 'intercity'.
        if (['intercity', 'outstation'].includes(normalizedTransportType)) {
          return resolveSetPriceForRide({ zoneId, serviceLocationId, transportType: 'taxi', vehicleTypeId });
        }
        return null;
      },
    },
  );
};

export const getAllowedRidePaymentMethodsForPricing = async ({ zoneId = null, serviceLocationId = null, transportType = 'taxi', vehicleTypeId = null }) => {
  const pricingRule = await resolveSetPriceForRide({ zoneId, serviceLocationId, transportType, vehicleTypeId });

  return {
    pricingRule,
    allowedPaymentMethods: normalizeAllowedRidePaymentMethods(pricingRule?.payment_type),
  };
};

const normalizeRideTransportType = (value = 'taxi') => {
  const normalized = String(value || 'taxi').trim().toLowerCase() || 'taxi';

  if (normalized === 'both' || normalized === 'all') {
    return 'taxi';
  }

  return normalized;
};

/// Why this driver was refused, in words a driver can act on.
///
/// The five conditions on the accept filter all produced the same sentence,
/// which meant a driver seeing it - and whoever they called about it - could
/// not tell "you are offline" from "this ride is not for your vehicle". Read
/// only when a refusal has already happened, so it costs nothing in the normal
/// path.
const explainWhyDriverCannotAccept = async ({ driverId, ride }) => {
  const driver = await Driver.findById(driverId)
    .select('status availabilityStatus isOnRide deliveryServices vehicleType taxiVehicleType taxiServiceCategories taxiApproved')
    .lean();

  if (!driver) {
    return 'Driver account not found';
  }

  if (driver.status && driver.status !== 'approved' && driver.taxiApproved !== true) {
    return 'Your delivery account is not approved yet';
  }

  if (driver.availabilityStatus !== 'online') {
    return 'You are offline. Go online to accept rides';
  }

  if (driver.isOnRide) {
    return 'You are already on a ride. Finish it before accepting another';
  }

  if (!(driver.deliveryServices || []).includes('taxi')) {
    return 'Turn on Taxi in "Jobs you want" to accept rides';
  }

  const taken = driverTakesRide(driver, { regexes: await getDriverVehicleRegexes(ride), serviceType: ride.serviceType });
  if (!taken.vehicleOk) {
    return 'This ride is for a different vehicle type than yours';
  }
  if (!taken.categoryOk) {
    return 'Turn on this kind of ride (city / outstation / parcel) in your taxi settings to accept it';
  }

  return 'Driver is unavailable to accept this ride';
};

/**
 * A rider can take a ride when their own vehicle (bike, auto, car...) is the class the passenger
 * booked. Matched on the vehicle name against the platform's rider vehicle field, so a ride for a
 * class nobody on the road matches simply stays unassigned.
 */
const getDriverVehicleRegexes = async (ride) => {
  const vehicleTypeIds = normalizeVehicleTypeIds(ride.dispatchVehicleTypeIds || [], ride.vehicleTypeId);
  const vehicles = vehicleTypeIds.length
    ? await Vehicle.find({ _id: { $in: vehicleTypeIds } }).select('name vehicle_type icon_types').lean()
    : [];

  const keys = [
    ...vehicles.flatMap((vehicle) => [vehicle?.name, vehicle?.vehicle_type, vehicle?.icon_types]),
    ride?.vehicleIconType,
    ride?.vehicleType,
  ]
    .flatMap((value) => [value, String(value || '').replace(/_/g, ' ')])
    .map(normalizeVehicleKey)
    .filter(Boolean);

  const unique = expandRiderVehicleKeys([...new Set(keys)]);
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return unique.map((key) => new RegExp(`^${escape(key)}$`, 'i'));
};

const buildDriverVehicleAcceptFilter = async (ride) =>
  driverRideFilter({ regexes: await getDriverVehicleRegexes(ride), serviceType: ride.serviceType });

/// Whether this rider's own vehicle is the class the ride was booked for (the same rule accepting
/// a ride applies), for listing rides a rider could take in advance.
export const driverVehicleMatchesRide = async (ride, driver) =>
  driverTakesRide(driver, { regexes: await getDriverVehicleRegexes(ride), serviceType: ride.serviceType }).ok;

/// Waiting charge for a parcel, applied once when the trip completes.
///
/// `arrivedAt` is stamped when the driver reaches the pickup and `startedAt`
/// when the parcel is collected, so the gap between them is the time the driver
/// spent waiting for the sender. The free window and per-minute rate come from
/// the delivery tariff the fare was priced on, locked onto the ride at booking
/// so they follow the pickup zone just as the fare does.
///
/// Only whole elapsed minutes are charged, so a part-minute is never rounded up
/// against the customer. The cap is a safety net: if a driver marks the pickup
/// and forgets to start the trip, this bounds the damage rather than billing
/// them for the rest of the day.
const PARCEL_WAITING_CHARGE_CAP_MINUTES = 60;

const applyParcelWaitingCharge = async (ride) => {
  if (!ride || (ride.serviceType || 'ride') !== 'parcel') return;
  if (!ride.arrivedAt || !ride.startedAt) return;
  if (Number(ride.waitingCharge) > 0) return; // already applied

  // Multi-pickup: only the time spent at each stop counts, never the drive between stops.
  const stops = Array.isArray(ride.parcel?.pickupStops) ? ride.parcel.pickupStops : [];
  const elapsedMs = stops.length > 1
    ? stops.reduce(
      (total, s) => total + (Math.max(0, new Date(s.pickedUpAt).getTime() - new Date(s.arrivedAt).getTime()) || 0),
      0,
    )
    : new Date(ride.startedAt).getTime() - new Date(ride.arrivedAt).getTime();
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return;

  let perMinute;
  let freeMinutes;

  if (ride.pricingSnapshot?.delivery_tariff_source) {
    perMinute = Math.max(0, Number(ride.pricingSnapshot.waiting_charge) || 0);
    freeMinutes = Math.max(0, Number(ride.pricingSnapshot.free_waiting_before) || 0);
  } else {
    // Booked before the terms were locked onto the ride: read the vehicle, as
    // this always did.
    const vehicle = ride.vehicleTypeId
      ? await Vehicle.findById(ride.vehicleTypeId).select('delivery_distance_pricing').lean()
      : null;
    const pricing = vehicle?.delivery_distance_pricing || {};
    perMinute = Math.max(0, Number(pricing.time_price) || 0);
    freeMinutes = Math.max(0, Number(pricing.free_time) || 0);
  }

  if (perMinute <= 0) return;
  const waitedMinutes = Math.floor(elapsedMs / 60000);
  const chargeableMinutes = Math.min(
    Math.max(0, waitedMinutes - freeMinutes),
    PARCEL_WAITING_CHARGE_CAP_MINUTES,
  );
  if (chargeableMinutes <= 0) return;

  const charge = Math.round(chargeableMinutes * perMinute * 100) / 100;

  ride.waitingMinutes = chargeableMinutes;
  ride.waitingCharge = charge;
  // Added before the ride is saved, because the wallet settlement that follows
  // completion reads ride.fare.
  ride.fare = Math.round((Number(ride.fare || 0) + charge) * 100) / 100;
};

export const syncDeliveryWithRide = async (ride) => {
  if (!ride || (ride.serviceType || 'ride') !== 'parcel') {
    return null;
  }

  const payload = {
    rideId: ride._id,
    userId: ride.userId,
    driverId: ride.driverId || null,
    vehicleTypeId: ride.vehicleTypeId || null,
    vehicleIconType: ride.vehicleIconType || '',
    vehicleIconUrl: ride.vehicleIconUrl || '',
    status: ride.status,
    liveStatus: ride.liveStatus,
    pickupLocation: ride.pickupLocation,
    pickupAddress: normalizeAddress(ride.pickupAddress),
    dropLocation: ride.dropLocation,
    dropAddress: normalizeAddress(ride.dropAddress),
    fare: ride.fare,
    waitingMinutes: ride.waitingMinutes || 0,
    waitingCharge: ride.waitingCharge || 0,
    paymentMethod: ride.paymentMethod,
    parcel: {
      ...normalizeParcelPayload(ride.parcel),
      pickupProof: normalizeParcelProof(ride.parcel?.pickupProof),
      deliveryProof: normalizeParcelProof(ride.parcel?.deliveryProof),
    },
    acceptedAt: ride.acceptedAt || null,
    startedAt: ride.startedAt || null,
    completedAt: ride.completedAt || null,
  };

  if (ride.deliveryId) {
    return Delivery.findByIdAndUpdate(ride.deliveryId, payload, { returnDocument: 'after' });
  }

  const delivery = await Delivery.create(payload);
  ride.deliveryId = delivery._id;
  await ride.save();
  return delivery;
};

/// Zone and service location a pickup sits in, or nulls outside every zone.
/// Imported lazily: matchingService already imports this module.
export const resolveZoneForPickup = async (pickupCoords) => {
  try {
    const { findZoneByPickup } = await import('./matchingService.js');
    const zone = await findZoneByPickup(pickupCoords);
    const serviceLocationId = zone?.service_location_id?._id || zone?.service_location_id;
    return {
      zoneId: zone?._id ? String(zone._id) : null,
      serviceLocationId: serviceLocationId ? String(serviceLocationId) : null,
    };
  } catch {
    return { zoneId: null, serviceLocationId: null };
  }
};

/// Service location of the zone a pickup sits in, or null outside every zone.
export const resolveServiceLocationIdForPickup = async (pickupCoords) =>
  (await resolveZoneForPickup(pickupCoords)).serviceLocationId;

const MIN_TRIP_METERS = 200;

const haversineFallbackMeters = (c1, c2) => {
  if (!Array.isArray(c1) || !Array.isArray(c2) || c1.length < 2 || c2.length < 2) return 0;
  const [lng1, lat1] = c1.map(Number);
  const [lng2, lat2] = c2.map(Number);
  if (!Number.isFinite(lng1) || !Number.isFinite(lat1) || !Number.isFinite(lng2) || !Number.isFinite(lat2)) return 0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

/// A COD booking: the advance is already paid. The ride is a cash ride for the driver, with a `cod` block.
const buildRideCodFields = (cod, fare) => {
  if (!cod) return {};
  const advance = Math.min(Math.max(0, Number(cod.advanceAmount) || 0), Math.max(0, Number(fare) || 0));
  return {
    // 'online' only for an outstation ride whose rest is paid online as well.
    paymentMethod: cod.paymentMethod === 'online' ? 'online' : 'cash',
    cod: {
      enabled: true,
      percent: Number(cod.percent) || 0,
      advanceAmount: advance,
      advanceWalletAmount: Number(cod.advanceWalletAmount) || 0,
      advanceOnlineAmount: Number(cod.advanceOnlineAmount) || 0,
      remainingAmount: Math.max(0, Math.round(((Number(fare) || 0) - advance) * 100) / 100),
      advanceStatus: advance > 0 ? 'paid' : 'none',
      advanceRef: { orderId: cod.razorpayOrderId || '', paymentId: cod.razorpayPaymentId || '' },
    },
  };
};

export const isOutstationService = (serviceType) => normalizeServiceType(serviceType) === 'intercity';

/**
 * The fare an outstation booking will get (same tariff, route and formula as createRideRecord), before anything
 * is booked: the advance is a share of it. `fare` is null when the tariff has no outstation price.
 */
export const quoteOutstationRide = async (body = {}) => {
  const pickupCoords = normalizePoint(body.pickup, 'pickup');
  const dropCoords = normalizePoint(body.drop, 'drop');
  const intercity = body.intercity || {};
  const travelDate = normalizeScheduledAt(body.scheduledAt) || normalizeScheduledAt(intercity.travelDate) || new Date();
  const returnDate = normalizeScheduledAt(intercity.returnDate || intercity.returnAt);
  if (isRoundTripType(intercity.tripType)) {
    // The trip is billed per day, so without a return date the driver would wait for free.
    if (!returnDate) throw new ApiError(400, 'Choose the return date for a round trip', { code: 'RETURN_DATE_REQUIRED' });
    const day = (date) => new Date(date.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (day(returnDate) < day(travelDate)) {
      throw new ApiError(400, 'The return date cannot be before the travel date', { code: 'RETURN_DATE_INVALID' });
    }
  }

  const zone = body.zone_id && body.service_location_id ? null : await resolveZoneForPickup(pickupCoords);
  const [{ pricingRule }, route] = await Promise.all([
    getAllowedRidePaymentMethodsForPricing({
      zoneId: body.zone_id || zone?.zoneId || null,
      serviceLocationId: body.service_location_id || zone?.serviceLocationId || null,
      transportType: normalizeRideTransportType(body.transport_type),
      vehicleTypeId: normalizeVehicleTypeIds(body.vehicleTypeIds, body.vehicleTypeId)[0] || null,
    }),
    resolveRideRoute({ pickupCoords, dropCoords }),
  ]);
  const distanceMeters = route?.distanceMeters || Number(body.estimatedDistanceMeters)
    || Math.round(haversineFallbackMeters(pickupCoords, dropCoords) * 1.3);
  const pricing = computeOutstationFare({
    setPrice: pricingRule,
    distanceMeters,
    durationMinutes: route?.durationMinutes || Number(body.estimatedDurationMinutes) || Math.round((distanceMeters / 1000) * 2.4),
    tripType: intercity.tripType,
    travelDate,
    returnDate,
  });
  return { fare: pricing ? Math.round(pricing.total + Math.max(0, Number(body.platformFee) || 0)) : null, pricing };
};

export const createRideRecord = async ({
  userId,
  pickupCoords,
  dropCoords,
  pickupAddress,
  dropAddress,
  fare,
  extraPickupCharge = 0, // parcel only: already inside `fare`; kept so a membership can return it
  estimatedDistanceMeters,
  estimatedDurationMinutes,
  vehicleTypeId,
  vehicleTypeIds,
  vehicleIconType,
  vehicleIconUrl,
  paymentMethod,
  serviceType,
  parcel,
  intercity,
  promo_code,
  zone_id,
  service_location_id,
  transport_type,
  scheduledAt,
  bookingMode,
  userMaxBidFare,
  bidStepAmount,
  platformFee,
  surgeMultiplier,
  cod = null,
}) => {
  const user = await User.findById(userId);

  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  // Pickup and drop at the same spot is not a trip (rides and parcels both land here).
  if (haversineFallbackMeters(pickupCoords, dropCoords) < MIN_TRIP_METERS) {
    throw new ApiError(400, `Drop location must be at least ${MIN_TRIP_METERS} m away from pickup`, { code: 'TRIP_TOO_SHORT' });
  }

  const requestedScheduledAt = normalizeScheduledAt(scheduledAt);
  if (scheduledAt && !requestedScheduledAt) {
    throw new ApiError(400, 'scheduledAt is invalid');
  }
  const scheduleAhead = requestedScheduledAt ? requestedScheduledAt.getTime() - Date.now() : 0;
  if (requestedScheduledAt && scheduleAhead >= SCHEDULE_NOW_TOLERANCE_MS && scheduleAhead < SCHEDULE_MIN_LEAD_MS) {
    throw new ApiError(400, 'Pick a pickup time at least 15 minutes from now, or book the ride now', { code: 'SCHEDULE_TOO_SOON' });
  }
  if (scheduleAhead > SCHEDULE_MAX_AHEAD_MS) {
    throw new ApiError(400, 'Rides can be scheduled up to 30 days ahead', { code: 'SCHEDULE_TOO_FAR' });
  }
  // Under the tolerance (or in the past) it is a ride now.
  const normalizedScheduledAt = scheduleAhead >= SCHEDULE_NOW_TOLERANCE_MS ? requestedScheduledAt : null;
  const reservation = isReservation(normalizedScheduledAt);

  // A ride now replaces whatever the rider was on; a reservation leaves it be.
  if (!reservation) {
    await clearUserActiveRideIfPresent(user);
  }

  const riderOtp = await resolveRiderOtp(user);

  let safeFare = Number(fare);
  const safeEstimatedDistanceMeters = Math.max(0, Number(estimatedDistanceMeters || 0));
  const safeEstimatedDurationMinutes = Math.max(0, Number(estimatedDurationMinutes || 0));

  if (!Number.isFinite(safeFare) || safeFare < 0) {
    throw new ApiError(400, 'fare must be a positive number or zero');
  }
  // Whole rupees: the app shows the quote rounded (₹58), and the rider must
  // collect that same amount, not ₹57.62.
  safeFare = Math.round(safeFare);

  const dispatchVehicleTypeIds = normalizeVehicleTypeIds(vehicleTypeIds, vehicleTypeId);

  if (dispatchVehicleTypeIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    throw new ApiError(400, 'vehicleTypeId is invalid');
  }

  const primaryVehicleTypeId = dispatchVehicleTypeIds[0] || null;
  const primaryVehicle = primaryVehicleTypeId
    ? await Vehicle.findById(primaryVehicleTypeId).select('name icon_types category vehicle_type icon map_icon image dispatch_type admin_commission_type_from_driver admin_commission_from_driver').lean()
    : null;
  const resolvedVehicleIconUrl = String(
    vehicleIconUrl || primaryVehicle?.image || primaryVehicle?.map_icon || primaryVehicle?.icon || '',
  ).trim();
  // Neither app sends this, so taking it only from the request left it empty on
  // every ride and both maps fell through to the default car marker. The
  // catalog already records the family ('bike' for a scooty, 'auto', ...).
  const resolvedVehicleIconType = String(
    vehicleIconType ||
    primaryVehicle?.icon_types ||
    primaryVehicle?.category ||
    primaryVehicle?.vehicle_type ||
    '',
  ).trim();
  const normalizedTransportType = normalizeRideTransportType(transport_type);
  // The rider app sends neither id, so every ride was stored without a zone
  // or city and priced its commission and waiting charge from a fallback
  // tariff row instead of the pickup zone's. Taken from the pickup when absent.
  const pickupZone =
    (zone_id && mongoose.Types.ObjectId.isValid(zone_id)) &&
    (service_location_id && mongoose.Types.ObjectId.isValid(service_location_id))
      ? null
      : await resolveZoneForPickup(pickupCoords);
  const zoneIdInput =
    zone_id && mongoose.Types.ObjectId.isValid(zone_id) ? zone_id : pickupZone?.zoneId;
  const serviceLocationIdInput =
    service_location_id && mongoose.Types.ObjectId.isValid(service_location_id)
      ? service_location_id
      : pickupZone?.serviceLocationId;
  const resolvedZoneId = zoneIdInput ? new mongoose.Types.ObjectId(zoneIdInput) : null;
  const resolvedServiceLocationId = serviceLocationIdInput
    ? new mongoose.Types.ObjectId(serviceLocationIdInput)
    : null;
  const { pricingRule, allowedPaymentMethods } = await getAllowedRidePaymentMethodsForPricing({
    zoneId: resolvedZoneId,
    serviceLocationId: resolvedServiceLocationId,
    transportType: normalizedTransportType,
    vehicleTypeId: primaryVehicleTypeId,
  });
  const normalizedPaymentMethod = normalizeRidePaymentMethod(paymentMethod);
  const resolvedRequestedPaymentMethod = allowedPaymentMethods.includes(normalizedPaymentMethod)
    ? normalizedPaymentMethod
    : (allowedPaymentMethods[0] || 'cash');
  const requestedBookingMode = String(bookingMode || '').trim().toLowerCase();
  const normalizedServiceType = normalizeServiceType(serviceType);

  const multiPickupWaypoints = Array.isArray(parcel?.pickupStops) && parcel.pickupStops.length > 1
    ? parcel.pickupStops.slice(1).map((s) => s?.location?.coordinates).filter(Boolean)
    : [];

  // Never fatal: `resolveRideRoute` swallows its own failures and returns null,
  // so a routing outage costs a polyline rather than the booking.
  const resolvedRoute = await resolveRideRoute({ pickupCoords, dropCoords, stops: multiPickupWaypoints });

  // Deliveries send neither figure, and a rider's estimate is only ever a
  // guess, so the routed values win where we have them.
  const fallbackDirectMeters = Math.round(haversineFallbackMeters(pickupCoords, dropCoords) * 1.3);
  const routedDistanceMeters = resolvedRoute?.distanceMeters > 0
    ? resolvedRoute.distanceMeters
    : (safeEstimatedDistanceMeters > 0 ? safeEstimatedDistanceMeters : fallbackDirectMeters);
  const fallbackDurationMinutes = Math.round((routedDistanceMeters / 1000) * 2.4);
  const routedDurationMinutes = resolvedRoute?.durationMinutes > 0
    ? resolvedRoute.durationMinutes
    : (safeEstimatedDurationMinutes > 0 ? safeEstimatedDurationMinutes : fallbackDurationMinutes);
  const routeDocument = resolvedRoute
    ? {
        polyline: resolvedRoute.polyline,
        distanceMeters: resolvedRoute.distanceMeters,
        durationMinutes: resolvedRoute.durationMinutes,
        provider: resolvedRoute.provider,
        fetchedAt: resolvedRoute.fetchedAt,
      }
    : undefined;

  // Outstation (one way / round trip) is priced here from the vehicle's tariff, not taken from the
  // app: the app sends the trip fare plus its platform fee, so that fee is kept and the trip part
  // replaced. A tariff with no outstation pricing leaves the app's fare as it was.
  const outstationQuote = normalizedServiceType === 'intercity'
    ? computeOutstationFare({
        setPrice: pricingRule,
        distanceMeters: routedDistanceMeters,
        durationMinutes: routedDurationMinutes,
        tripType: intercity?.tripType,
        travelDate: normalizedScheduledAt || intercity?.travelDate || null,
        returnDate: intercity?.returnDate || intercity?.returnAt || null,
      })
    : null;
  if (outstationQuote) {
    const appPlatformFee = Math.max(0, Number(platformFee) || 0);
    safeFare = Math.round(outstationQuote.total + appPlatformFee);
  } else if (pricingRule) {
    const baseDistKm = Math.max(0, Number(pricingRule.base_distance || 0));
    const basePrice = Math.max(0, Number(pricingRule.base_price || 0));
    const perKm = Math.max(0, Number(pricingRule.price_per_distance || 0));
    const perMin = Math.max(0, Number(pricingRule.price_per_time || 0));
    const distKm = routedDistanceMeters / 1000;
    const extraKm = Math.max(0, distKm - baseDistKm);
    const surge = Math.max(1, Number(surgeMultiplier) || 1);
    const tariffFare = Math.round((basePrice + extraKm * perKm + routedDurationMinutes * perMin) * surge);
    if (tariffFare > 0 && (safeFare <= 0 || safeFare < Math.max(10, Math.round(tariffFare * (promo_code ? 0.1 : 0.4))))) {
      safeFare = tariffFare;
    }
  }
  if (safeFare <= 0 && requestedBookingMode !== 'bidding') {
    throw new ApiError(400, 'fare must be greater than zero');
  }

  const bidRideSettings = await getBidRideSettings();
  // Bidding wait window: 0 = instant (no cool-off between rider fare raises).
  // toPositiveNumber would reject a configured 0 and fall back, so read it as a
  // non-negative number and default to 0 (instant).
  const rawFareIncreaseWait = Number(bidRideSettings.user_fare_increase_wait_minutes);
  const fareIncreaseWaitMinutes =
    Number.isFinite(rawFareIncreaseWait) && rawFareIncreaseWait >= 0 ? rawFareIncreaseWait : 0;
  // Whether this booking may be negotiated is the admin's call, not the app's.
  // The policy weighs the master switch, the services bidding is switched on
  // for, whether this vehicle is marked biddable, and the distance cap - which
  // had been sitting in the settings unread. A request the policy turns down
  // is booked at the quoted fare rather than refused, so an app that has not
  // caught up with the setting still books.
  const biddingPolicy = await resolveBiddingPolicy({
    vehicle: primaryVehicle,
    serviceType: normalizedServiceType,
    distanceMeters: safeEstimatedDistanceMeters,
    bidSettings: bidRideSettings,
  });
  // Rapido's behaviour, and what the client asked for: a rider who is waiting
  // and getting nobody should be offered the chance to add to their fare,
  // whether or not they thought about bidding when they booked. Applies only
  // to the raise-your-own-fare mode - an outstation ride hands pricing to the
  // drivers, which is a different thing to opt into, so that still needs the
  // rider to ask for it.
  const offerFareRaiseWithoutOptIn =
    biddingPolicy.allowed &&
    biddingPolicy.mode === 'user_increment_only' &&
    String(bidRideSettings.user_increment_always ?? '1').trim() === '1';
  const pricingNegotiationMode = biddingPolicy.allowed
    && (requestedBookingMode === 'bidding' || offerFareRaiseWithoutOptIn)
    ? biddingPolicy.mode
    : 'none';
  // A rider who never asked for bidding must still be charged what they were
  // quoted. Opting in starts them at the bid floor, which the admin may have
  // set above the fare; this path starts at the fare itself and only moves if
  // the rider chooses to raise it.
  const startsAtQuotedFare = pricingNegotiationMode === 'user_increment_only'
    && requestedBookingMode !== 'bidding';
  const effectiveBookingMode = pricingNegotiationMode === 'driver_bid' ? 'bidding' : 'normal';
  // One step amount now, the rider's, because the rider is the only one who
  // ever moves the fare. The separate driver step only applied to driver bids.
  const configuredBidStepAmount = pricingNegotiationMode !== 'none'
    ? normalizeBidStepAmount(bidRideSettings.user_bidding_amount_increase_or_decrease)
    : normalizeBidStepAmount(bidStepAmount);
  const effectiveBidStepAmount = configuredBidStepAmount || normalizeBidStepAmount(bidStepAmount);
  const bidRideRange = resolveBidRideRange({
    baseFare: safeFare,
    bidStepAmount: effectiveBidStepAmount,
    settings: bidRideSettings,
  });
  const effectiveUserMaxBidFare = pricingNegotiationMode === 'driver_bid'
    ? clampBidAmountWithinRange({
        amount: userMaxBidFare,
        minFare: bidRideRange.userBidFloorFare,
        maxFare: Math.min(bidRideRange.userBidCeilingFare, bidRideRange.driverBidCeilingFare),
        baseFare: safeFare,
        bidStepAmount: effectiveBidStepAmount,
      })
    : pricingNegotiationMode === 'user_increment_only'
      ? clampBidAmountWithinRange({
          amount: safeFare,
          minFare: startsAtQuotedFare ? safeFare : bidRideRange.userBidFloorFare,
          maxFare: Math.max(safeFare, bidRideRange.userBidCeilingFare),
          baseFare: safeFare,
          bidStepAmount: effectiveBidStepAmount,
        })
      : safeFare;
  // The floor has to be the fare the rider is actually starting at, not the
  // raw quote. A quote of 159.30 is charged as 159 - every bid figure is a
  // whole number of rupees - and a floor of 159.30 would sit fractionally
  // above the fare it is meant to be the floor of.
  const effectiveBidFloorFare = pricingNegotiationMode === 'driver_bid'
    ? bidRideRange.driverBidFloorFare
    : pricingNegotiationMode === 'user_increment_only'
      ? (startsAtQuotedFare ? effectiveUserMaxBidFare : bidRideRange.userBidFloorFare)
      : safeFare;
  const effectiveBidCeilingMaxFare = pricingNegotiationMode === 'driver_bid'
    ? Math.min(bidRideRange.userBidCeilingFare, bidRideRange.driverBidCeilingFare)
    : pricingNegotiationMode === 'user_increment_only'
      ? Math.max(safeFare, bidRideRange.userBidCeilingFare)
      : safeFare;
  const effectiveStartingFare = pricingNegotiationMode === 'user_increment_only'
    ? effectiveUserMaxBidFare
    : safeFare;
  const nextFareIncreaseAt = pricingNegotiationMode === 'user_increment_only'
    ? new Date(Date.now() + fareIncreaseWaitMinutes * 60 * 1000)
    : null;
  const parcelCommissionFallback =
    normalizedServiceType === 'parcel'
      ? {
          admin_commission_type_from_driver: Number(primaryVehicle?.admin_commission_type_from_driver ?? 1),
          admin_commission_from_driver: Number(primaryVehicle?.admin_commission_from_driver ?? 0),
        }
      : null;
  // The per-ride fee the rider was charged on top of the trip, kept apart so
  // settlement pays it to admin rather than the driver. Taken from what the app
  // says it added and capped at what this tariff allows: a build that predates
  // the fee adds none and sends none, and a driver must never pay for a fee the
  // rider was not charged.
  const configuredPlatformFee = Number(pricingRule?.admin_commision_type ?? 1) === 1
    ? (safeFare * Math.max(0, Number(pricingRule?.admin_commision) || 0)) / 100
    : Math.max(0, Number(pricingRule?.admin_commision) || 0);
  const riderPlatformFee = Math.round(
    Math.min(Math.max(0, Number(platformFee) || 0), configuredPlatformFee) * 100,
  ) / 100;

  const pricingSnapshot = {
    setPriceId: pricingRule?._id || null,
    admin_commission_type_from_driver: Number(pricingRule?.admin_commission_type_from_driver ?? parcelCommissionFallback?.admin_commission_type_from_driver ?? 1),
    admin_commission_from_driver: Number(pricingRule?.admin_commission_from_driver ?? parcelCommissionFallback?.admin_commission_from_driver ?? 0),
    waiting_charge: Number(pricingRule?.waiting_charge ?? 0),
    free_waiting_before: Number(pricingRule?.free_waiting_before ?? 0),
    free_waiting_after: Number(pricingRule?.free_waiting_after ?? 0),
    allowed_payment_methods: allowedPaymentMethods,
    rider_platform_fee: riderPlatformFee,
    resolvedAt: pricingRule ? new Date() : null,
  };

  // The surge this fare was quoted under, kept on the ride so the driver's
  // offer can say "1.2x surge ride" and reports can separate surge income. The
  // fare already includes it. Surge is set per vehicle type, so it is the
  // booked vehicle's surge at the pickup - read here rather than taken from
  // the app, whose older builds send one multiplier for every vehicle.
  // `surgeMultiplier` from the app is only used if the vehicle is still
  // surging, to keep the value the fare was quoted with.
  const pickupSurge = await getSurgeAt(pickupCoords?.[1], pickupCoords?.[0]).catch(() => null);
  const surgeProfiles = await getSurgeProfiles().catch(() => null);
  const vehicleSurge = surgeProfiles
    ? surgeForVehicle(pickupSurge, surgeProfiles, primaryVehicleTypeId).multiplier
    : 1;
  const quotedSurge = Number(surgeMultiplier);
  const rideSurgeMultiplier = vehicleSurge > 1
    ? Math.min(
      ABSOLUTE_MAX_MULTIPLIER,
      Number.isFinite(quotedSurge) && quotedSurge > 1 ? Math.min(quotedSurge, vehicleSurge) : vehicleSurge,
    )
    : 1;
  const rideSurge = {
    multiplier: Math.round(rideSurgeMultiplier * 100) / 100,
    source: rideSurgeMultiplier > 1 ? 'automatic' : 'none',
    hex: pickupSurge?.hex || '',
  };

  // City, airport or outstation, worked out here rather than trusted from the
  // app, so reports and the driver can tell the trips apart.
  const tripClass = await classifyTrip({ pickup: pickupCoords, drop: dropCoords }).catch(() => null);
  const tripCategory = {
    category: tripClass?.category || 'city',
    airport_id: tripClass?.airport?.id || null,
    airport_name: tripClass?.airport?.name || '',
    airport_fee: Number(tripClass?.airport?.total_fee || 0),
  };

  const promoCode = typeof promo_code === 'string' ? promo_code.trim() : '';

  if (!promoCode) {
    const ride = await Ride.create({
      userId,
      vehicleTypeId: primaryVehicleTypeId,
      dispatchVehicleTypeIds,
      vehicleIconType: resolvedVehicleIconType,
      vehicleIconUrl: resolvedVehicleIconUrl,
      ...(routeDocument ? { route: routeDocument } : {}),
      serviceType: normalizedServiceType,
      pickupLocation: toPoint(pickupCoords, 'pickup'),
      pickupAddress: normalizeAddress(pickupAddress),
      dropLocation: toPoint(dropCoords, 'drop'),
      dropAddress: normalizeAddress(dropAddress),
      fare: effectiveStartingFare,
      baseFare: safeFare,
      bookingMode: effectiveBookingMode,
      pricingNegotiationMode,
      biddingStatus: pricingNegotiationMode === 'driver_bid' ? 'open' : 'none',
      bidStepAmount: effectiveBidStepAmount,
      bidFloorFare: effectiveBidFloorFare,
      userMaxBidFare: effectiveUserMaxBidFare,
      bidCeilingMaxFare: effectiveBidCeilingMaxFare,
      fareIncreaseWaitMinutes: pricingNegotiationMode === 'user_increment_only' ? fareIncreaseWaitMinutes : 0,
      nextFareIncreaseAt,
      estimatedDistanceMeters: routedDistanceMeters,
      estimatedDurationMinutes: routedDurationMinutes,
      paymentMethod: resolvedRequestedPaymentMethod,
      ...buildRideCodFields(cod, effectiveStartingFare),
      otp: riderOtp,
      service_location_id: resolvedServiceLocationId,
      transport_type: normalizedTransportType,
      pricingSnapshot,
      surge: rideSurge,
      trip_category: tripCategory,
      parcel: normalizeParcelPayload(parcel),
      intercity: { ...normalizeIntercityPayload(intercity), ...(outstationQuote ? { pricing: outstationQuote } : {}) },
      scheduledAt: normalizedScheduledAt,
      status: RIDE_STATUS.SEARCHING,
      liveStatus: RIDE_LIVE_STATUS.SEARCHING,
    });

    if (!reservation) user.currentRideId = ride._id;
    await user.save();
    await applyRideMembership(ride, { multiPickup: extraPickupCharge });
    await syncDeliveryWithRide(ride);

    return ride;
  }

  // The rider app never sends a service location, and the promo is scoped by
  // one, so every booking with a coupon was refused outright. Work it out from
  // the pickup when the request leaves it out. Resolved before the transaction
  // so the zone lookup does not hold it open.
  const promoServiceLocationId = resolvedServiceLocationId ? String(resolvedServiceLocationId) : null;

  let lastError = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const session = await mongoose.startSession();

    try {
      session.startTransaction();

      const ride = await Ride.create(
        [
          {
            userId,
            vehicleTypeId: primaryVehicleTypeId,
            dispatchVehicleTypeIds,
            vehicleIconType: resolvedVehicleIconType,
            vehicleIconUrl: resolvedVehicleIconUrl,
            ...(routeDocument ? { route: routeDocument } : {}),
            serviceType: normalizedServiceType,
            pickupLocation: toPoint(pickupCoords, 'pickup'),
            pickupAddress: normalizeAddress(pickupAddress),
            dropLocation: toPoint(dropCoords, 'drop'),
            dropAddress: normalizeAddress(dropAddress),
            fare: effectiveStartingFare,
            baseFare: safeFare,
            bookingMode: effectiveBookingMode,
            pricingNegotiationMode,
            biddingStatus: pricingNegotiationMode === 'driver_bid' ? 'open' : 'none',
            bidStepAmount: effectiveBidStepAmount,
            bidFloorFare: effectiveBidFloorFare,
            userMaxBidFare: effectiveUserMaxBidFare,
            bidCeilingMaxFare: effectiveBidCeilingMaxFare,
            fareIncreaseWaitMinutes: pricingNegotiationMode === 'user_increment_only' ? fareIncreaseWaitMinutes : 0,
            nextFareIncreaseAt,
            estimatedDistanceMeters: routedDistanceMeters,
            estimatedDurationMinutes: routedDurationMinutes,
            paymentMethod: resolvedRequestedPaymentMethod,
            ...buildRideCodFields(cod, effectiveStartingFare),
            otp: riderOtp,
            service_location_id: resolvedServiceLocationId,
            transport_type: normalizedTransportType,
            pricingSnapshot,
            surge: rideSurge,
            trip_category: tripCategory,
            parcel: normalizeParcelPayload(parcel),
            intercity: { ...normalizeIntercityPayload(intercity), ...(outstationQuote ? { pricing: outstationQuote } : {}) },
            scheduledAt: normalizedScheduledAt,
            status: RIDE_STATUS.SEARCHING,
            liveStatus: RIDE_LIVE_STATUS.SEARCHING,
          },
        ],
        { session },
      );

      const rideDoc = ride[0];

      if (!reservation) user.currentRideId = rideDoc._id;
      await user.save({ session });

      await applyPromoToRideInTransaction({
        session,
        ride: rideDoc,
        userId,
        code: promoCode,
        fare: safeFare,
        service_location_id: promoServiceLocationId,
        transport_type: transport_type || 'taxi',
      });

      await session.commitTransaction();
      await applyRideMembership(rideDoc, { multiPickup: extraPickupCharge });
      await syncDeliveryWithRide(rideDoc);
      return rideDoc;
    } catch (error) {
      lastError = error;
      await session.abortTransaction();

      const isTransient =
        typeof error?.hasErrorLabel === 'function' &&
        (error.hasErrorLabel('TransientTransactionError') || error.hasErrorLabel('UnknownTransactionCommitResult'));

      if (!isTransient || attempt === 2) {
        throw error;
      }
    } finally {
      session.endSession();
    }
  }

  throw lastError || new ApiError(500, 'Failed to create ride with promo');
};

/**
 * The driver's last known position, to put on a ride the moment they accept
 * it. Without it the rider's map had no car to draw until the driver's phone
 * sent its first live fix - several seconds, longer on a weak signal. The live
 * fixes overwrite it as they arrive. Nothing when the driver has no usable
 * position on record.
 */
const driverLocationSeed = (driver) => {
  const coordinates = [
    driver?.lastLocation?.coordinates,
    driver?.currentLocation?.coordinates,
    driver?.location?.coordinates,
  ].find((c) => Array.isArray(c) && c.length === 2);
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return {};
  const [lng, lat] = coordinates.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return {};
  return {
    lastDriverLocation: {
      type: 'Point',
      coordinates: [lng, lat],
      heading: null,
      speed: null,
      updatedAt: new Date(),
    },
  };
};

export const getRideDetails = async (rideId) => {
  const ride = await Ride.findById(rideId)
    .populate('deliveryId')
    .populate('userId', 'name phone profileImage')
    .populate('driverId', 'name phone profileImage profilePhoto vehicleName vehicleType vehicleIconType vehicleNumber vehicleColor vehicleMake vehicleModel vehicleImage rating bankDetails.upiId bankDetails.qrCodeImage bankDetails.upiVerificationStatus bankDetails.upiVerifiedName');

  if (!ride) {
    throw new ApiError(404, 'Ride not found');
  }

  return ride;
};

export const getRideRoom = (rideId) => `ride_${rideId}`;

const activeRideStatuses = [RIDE_STATUS.SEARCHING, RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONGOING];

const populateRideRealtime = async (rideId) =>
  Ride.findById(rideId)
    .populate('deliveryId')
    .populate('userId', 'name phone profileImage')
    .populate('driverId', 'name phone profileImage profilePhoto vehicleName vehicleType vehicleIconType vehicleNumber vehicleColor vehicleMake vehicleModel vehicleImage rating bankDetails.upiId bankDetails.qrCodeImage bankDetails.upiVerificationStatus bankDetails.upiVerifiedName');

export const serializeRideRealtime = (ride) => ({
  rideId: String(ride._id),
  room: getRideRoom(ride._id),
  deliveryId: ride.deliveryId?._id ? String(ride.deliveryId._id) : ride.deliveryId ? String(ride.deliveryId) : null,
  type: ride.serviceType || 'ride',
  serviceType: ride.serviceType || 'ride',
  status: ride.status,
  liveStatus: ride.liveStatus,
  fare: ride.fare,
  baseFare: Number(ride.baseFare || ride.fare || 0),
  bookingMode: ride.bookingMode || 'normal',
  pricingNegotiationMode: ride.pricingNegotiationMode || 'none',
  biddingStatus: ride.biddingStatus || 'none',
  bidStepAmount: Number(ride.bidStepAmount || DEFAULT_BID_STEP_AMOUNT),
  bidFloorFare: Number(ride.bidFloorFare ?? ride.baseFare ?? ride.fare ?? 0),
  userMaxBidFare: Number(ride.userMaxBidFare || ride.fare || 0),
  bidCeilingMaxFare: Number(ride.bidCeilingMaxFare || ride.userMaxBidFare || ride.fare || 0),
  fareIncreaseWaitMinutes: Number(ride.fareIncreaseWaitMinutes || 0),
  nextFareIncreaseAt: ride.nextFareIncreaseAt || null,
  acceptedBidId: ride.acceptedBidId ? String(ride.acceptedBidId) : null,
  estimatedDistanceMeters: ride.estimatedDistanceMeters || 0,
  estimatedDurationMinutes: ride.estimatedDurationMinutes || 0,
  /// The stored road route. Both apps decode this rather than each fetching
  /// their own, which is what keeps the rider's line and the driver's identical.
  route: ride.route?.polyline
    ? {
        polyline: ride.route.polyline,
        distanceMeters: Number(ride.route.distanceMeters || 0),
        durationMinutes: Number(ride.route.durationMinutes || 0),
        provider: ride.route.provider || '',
      }
    : null,
  paymentMethod: ride.paymentMethod,
  // COD with an advance: what was paid up front, what is still owed in cash, refund status after a cancel.
  cod: serializeCod(ride),
  amountDue: rideAmountDue(ride),
  cashCollected: Boolean(ride.cashCollectedAt),
  collectedVia: ride.collectedVia || 'cash',
  // Driver's own static UPI handle + QR, exposed to the rider ONLY once admin
  // has verified it. The rider app uses this at ride-end to render a scannable
  // QR and a upi:// deep link. Never includes bank account number / IFSC.
  driverPayment: (() => {
    const bank = ride.driverId?.bankDetails;
    if (!bank || bank.upiVerificationStatus !== 'verified') return null;
    if (!bank.upiId && !bank.qrCodeImage) return null;
    return {
      upiId: bank.upiId || '',
      qrCodeImage: bank.qrCodeImage || '',
      payeeName: ride.driverId?.name || '',
    };
  })(),
  driverPaymentCollection: ride.driverPaymentCollection
    ? {
        provider: ride.driverPaymentCollection.provider || '',
        providerId: ride.driverPaymentCollection.providerId || '',
        providerOrderId: ride.driverPaymentCollection.providerOrderId || '',
        providerPaymentId: ride.driverPaymentCollection.providerPaymentId || '',
        providerMode: ride.driverPaymentCollection.providerMode || '',
        source: ride.driverPaymentCollection.source || '',
        status: ride.driverPaymentCollection.status || 'pending',
        amount: Number(ride.driverPaymentCollection.amount || 0),
        currency: ride.driverPaymentCollection.currency || 'INR',
        linkUrl: ride.driverPaymentCollection.linkUrl || '',
        paidAt: ride.driverPaymentCollection.paidAt || null,
        updatedAt: ride.driverPaymentCollection.updatedAt || null,
      }
    : null,
  otp: ride.otp || '',
  parcel: ride.deliveryId?.parcel || ride.parcel || null,
  intercity: ride.intercity || null,
  commissionAmount: ride.commissionAmount,
  driverEarnings: ride.driverEarnings,
  promo: ride.promo?.code ? ride.promo : null,
  membership: ride.membership || null,
  pricingSnapshot: ride.pricingSnapshot
    ? {
        setPriceId: ride.pricingSnapshot.setPriceId || null,
        admin_commission_type_from_driver: Number(ride.pricingSnapshot.admin_commission_type_from_driver ?? 1),
        admin_commission_from_driver: Number(ride.pricingSnapshot.admin_commission_from_driver ?? 0),
        waiting_charge: Number(ride.pricingSnapshot.waiting_charge ?? 0),
        free_waiting_before: Number(ride.pricingSnapshot.free_waiting_before ?? 0),
        free_waiting_after: Number(ride.pricingSnapshot.free_waiting_after ?? 0),
        allowed_payment_methods: normalizeAllowedRidePaymentMethods(ride.pricingSnapshot.allowed_payment_methods),
        resolvedAt: ride.pricingSnapshot.resolvedAt || null,
      }
    : null,
  // Lets the rider's map pick this vehicle's own art rather than the generic
  // family silhouette, so both maps show the same thing.
  vehicleTypeId: ride.vehicleTypeId ? String(ride.vehicleTypeId) : '',
  vehicleIconType: ride.vehicleIconType || '',
  vehicleIconUrl: ride.vehicleIconUrl || '',
  pickupLocation: ride.pickupLocation,
  pickupAddress: ride.pickupAddress || '',
  dropLocation: ride.dropLocation,
  dropAddress: ride.dropAddress || '',
  scheduledAt: ride.scheduledAt || null,
  acceptedAt: ride.acceptedAt,
  arrivedAt: ride.arrivedAt,
  startedAt: ride.startedAt,
  completedAt: ride.completedAt,
  feedback: ride.feedback || null,
  lastDriverLocation: ride.lastDriverLocation?.coordinates?.length
    ? {
        type: ride.lastDriverLocation.type,
        coordinates: ride.lastDriverLocation.coordinates,
        heading: ride.lastDriverLocation.heading,
        speed: ride.lastDriverLocation.speed,
        updatedAt: ride.lastDriverLocation.updatedAt,
      }
    : null,
  user: ride.userId,
  driver: ride.driverId,
});

export const ensureRideParticipantAccess = async ({ rideId, role, entityId }) => {
  const ride = await Ride.findById(rideId).select('userId driverId status liveStatus');

  if (!ride) {
    throw new ApiError(404, 'Ride not found');
  }

  const actorId = String(entityId);
  const isUser = role === 'user' && String(ride.userId) === actorId;
  const isDriver = role === 'driver' && ride.driverId && String(ride.driverId) === actorId;

  if (!isUser && !isDriver) {
    throw new ApiError(403, 'You are not allowed to access this ride room');
  }

  return ride;
};

export const getActiveRideForIdentity = async ({ role, entityId }) => {
  if (role === 'user') {
    const user = await User.findById(entityId).select('currentRideId');

    if (user?.currentRideId) {
      return populateRideRealtime(user.currentRideId);
    }

    // A reservation takes the slot once it is due (the driver heads out then), so the rider's app
    // opens it as their live trip.
    const due = await Ride.findOne({
      userId: entityId,
      // Not one whose time is long gone and never finished: that would pin a dead trip on the rider.
      scheduledAt: {
        $gte: new Date(Date.now() - 12 * 60 * 60 * 1000),
        $lte: new Date(Date.now() + SCHEDULED_RIDE_ACTIVE_LEAD_MS),
      },
      status: { $in: activeRideStatuses },
      liveStatus: { $nin: [RIDE_LIVE_STATUS.CANCELLED, RIDE_LIVE_STATUS.COMPLETED] },
    })
      .sort({ scheduledAt: 1 })
      .select('_id')
      .lean();
    if (!due) {
      return null;
    }

    await User.updateOne({ _id: entityId, currentRideId: null }, { currentRideId: due._id });
    return populateRideRealtime(due._id);
  }

  if (role === 'driver') {
    const rides = await Ride.find({
      driverId: entityId,
      status: { $in: activeRideStatuses },
    })
      .sort({ updatedAt: -1 })
      .populate('userId', 'name phone profileImage')
      .populate('driverId', 'name phone profileImage profilePhoto vehicleName vehicleType vehicleIconType vehicleNumber vehicleColor vehicleMake vehicleModel vehicleImage rating bankDetails.upiId bankDetails.qrCodeImage bankDetails.upiVerificationStatus bankDetails.upiVerifiedName');

    // A scheduled ride becomes the driver's live trip this long before pickup, so they can drive there
    // and the app opens it; earlier it waits in their Scheduled Rides list.
    const activeFrom = new Date(Date.now() + SCHEDULED_RIDE_ACTIVE_LEAD_MS);
    return rides.find((ride) => !isRideScheduledForFuture(ride, activeFrom)) || null;
  }

  return null;
};

export const listRideHistoryForIdentity = async ({ role, entityId, limit = 50, page = 1, category = 'all' }) => {
  if (!['user', 'driver'].includes(role)) {
    throw new ApiError(403, 'Only riders and drivers can access ride history');
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const query = role === 'driver' ? { driverId: entityId } : { userId: entityId };
  const normalizedCategory = String(category || 'all').trim().toLowerCase();

  if (normalizedCategory === 'rides') {
    query.serviceType = 'ride';
    query.scheduledAt = null;
  } else if (normalizedCategory === 'parcels') {
    query.serviceType = 'parcel';
    query.scheduledAt = null;
    query['parcel.isOutstation'] = { $ne: true };
    query['parcel.deliveryScope'] = { $ne: 'outstation' };
  } else if (normalizedCategory === 'outstation') {
    query.scheduledAt = null;
    query.$or = [
      { serviceType: 'intercity' },
      {
        serviceType: 'parcel',
        $or: [
          { 'parcel.isOutstation': true },
          { 'parcel.deliveryScope': 'outstation' },
        ],
      },
    ];
  } else if (normalizedCategory === 'scheduled') {
    query.scheduledAt = { $ne: null };
  }

  const counterpartPath = role === 'driver' ? 'userId' : 'driverId';
  const counterpartSelect =
    role === 'driver'
      ? 'name phone profileImage'
      : 'name phone profileImage profilePhoto vehicleName vehicleType vehicleIconType vehicleNumber vehicleColor vehicleMake vehicleModel vehicleImage rating';

  const ridesQuery = Ride.find(query)
    .select([
      '_id',
      'deliveryId',
      'serviceType',
      'status',
      'liveStatus',
      'fare',
      'baseFare',
      'bookingMode',
      'biddingStatus',
      'bidStepAmount',
      'userMaxBidFare',
      'acceptedBidId',
      'estimatedDistanceMeters',
      'estimatedDurationMinutes',
      'paymentMethod',
      'cod',
      'otp',
      'parcel',
      'intercity',
      'pricingSnapshot',
      'commissionAmount',
      'driverEarnings',
      'vehicleIconType',
      'vehicleIconUrl',
      'pickupLocation',
      'pickupAddress',
      'dropLocation',
      'dropAddress',
      'scheduledAt',
      'acceptedAt',
      'arrivedAt',
      'startedAt',
      'completedAt',
      'feedback',
      'createdAt',
      'updatedAt',
      'userId',
      'driverId',
    ].join(' '))
    .sort({ createdAt: -1 })
    .skip((safePage - 1) * safeLimit)
    .limit(safeLimit)
    .populate(counterpartPath, counterpartSelect)
    .lean();

  if (role === 'user') {
    ridesQuery.populate('deliveryId', 'parcel');
  }

  const [rides, total] = await Promise.all([
    ridesQuery,
    Ride.countDocuments(query),
  ]);

  return {
    results: rides.map((ride) => ({
    rideId: String(ride._id),
    deliveryId: ride.deliveryId?._id ? String(ride.deliveryId._id) : ride.deliveryId ? String(ride.deliveryId) : null,
    type: ride.serviceType || 'ride',
    serviceType: ride.serviceType || 'ride',
    status: ride.status,
    liveStatus: ride.liveStatus,
    fare: ride.fare,
    baseFare: Number(ride.baseFare || ride.fare || 0),
    bookingMode: ride.bookingMode || 'normal',
    biddingStatus: ride.biddingStatus || 'none',
    bidStepAmount: Number(ride.bidStepAmount || DEFAULT_BID_STEP_AMOUNT),
    bidFloorFare: Number(ride.bidFloorFare ?? ride.baseFare ?? ride.fare ?? 0),
    userMaxBidFare: Number(ride.userMaxBidFare || ride.fare || 0),
    bidCeilingMaxFare: Number(ride.bidCeilingMaxFare || ride.userMaxBidFare || ride.fare || 0),
    acceptedBidId: ride.acceptedBidId ? String(ride.acceptedBidId) : null,
    estimatedDistanceMeters: ride.estimatedDistanceMeters || 0,
    estimatedDurationMinutes: ride.estimatedDurationMinutes || 0,
    paymentMethod: ride.paymentMethod,
    // COD with an advance (null for every other ride).
    cod: serializeCod(ride),
    amountDue: rideAmountDue(ride),
    cashCollected: Boolean(ride.cashCollectedAt),
    otp: ride.otp || '',
    parcel: ride.deliveryId?.parcel || ride.parcel || null,
    intercity: ride.intercity || null,
    pricingSnapshot: ride.pricingSnapshot || null,
    commissionAmount: ride.commissionAmount,
    driverEarnings: ride.driverEarnings,
    vehicleIconType: ride.vehicleIconType,
    // Keep history responses light; giant data URLs can stall the activity screen.
    vehicleIconUrl: String(ride.vehicleIconUrl || '').startsWith('data:') ? '' : (ride.vehicleIconUrl || ''),
    pickupLocation: ride.pickupLocation,
    pickupAddress: ride.pickupAddress || '',
    dropLocation: ride.dropLocation,
    dropAddress: ride.dropAddress || '',
    scheduledAt: ride.scheduledAt || null,
    acceptedAt: ride.acceptedAt,
    arrivedAt: ride.arrivedAt,
    startedAt: ride.startedAt,
    completedAt: ride.completedAt,
    feedback: ride.feedback || null,
    createdAt: ride.createdAt,
    updatedAt: ride.updatedAt,
    user: role === 'driver' ? (ride.userId || null) : null,
    driver: role === 'user' ? (ride.driverId || null) : null,
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      hasNextPage: safePage * safeLimit < total,
      hasPrevPage: safePage > 1,
    },
  };
};

export const acceptRideAssignment = async ({ rideId, driverId }) => {
  // Written without a transaction on purpose.
  //
  // This deployment runs a standalone mongod, which rejects transactions
  // outright ("Transaction numbers are only allowed on a replica set member or
  // mongos") — so the previous version could never accept a ride here at all.
  //
  // The atomicity that actually matters is narrow: exactly one driver may win a
  // ride, and one driver may hold only one ride. Both are single-document
  // conditions, and a conditional findOneAndUpdate is atomic on a single
  // document without any transaction. The validations below are ordinary reads
  // because re-reading them inside a transaction bought nothing the two claims
  // below do not already guarantee.
  const ride = await Ride.findOne({
    _id: rideId,
    status: RIDE_STATUS.SEARCHING,
    driverId: null,
  });

  if (!ride) {
    throw new ApiError(409, 'Ride is no longer available for acceptance');
  }

  if (ride.bookingMode === 'bidding') {
    throw new ApiError(409, 'Bidding rides must be won through bid acceptance');
  }

  const driverVehicleFilter = await buildDriverVehicleAcceptFilter(ride);
  const driverFilter = {
    _id: driverId,
    availabilityStatus: 'online',
    isOnRide: { $ne: true },
    deliveryServices: 'taxi',
    ...driverVehicleFilter,
  };

  const driver = await Driver.findOne(driverFilter);

  if (!driver) {
    throw new ApiError(409, await explainWhyDriverCannotAccept({ driverId, ride }));
  }

  const blockedDriverIds = await getDriverIdsBlockedByUpcomingScheduledRides([driverId]);
  if (blockedDriverIds.has(String(driverId))) {
    throw new ApiError(409, 'Driver is blocked from new rides within 30 minutes of a scheduled trip');
  }

  const conflictingScheduledRide = await findDriverConflictingScheduledRide({
    driverId,
    ride,
    excludeRideId: ride._id,
  });
  if (conflictingScheduledRide) {
    throw new ApiError(409, 'Driver already has another scheduled trip in a similar time range');
  }

  await ensureDriverWalletCanAcceptRide(driver, { ride });

  // A trip booked for later does not occupy the driver now — they keep taking
  // rides until it is due.
  const occupyDriver = !isRideScheduledForFuture(ride);

  // Claim the driver first. The filter still requires isOnRide:false, so two
  // rides landing on the same driver at once cannot both succeed.
  const claimedDriver = await Driver.findOneAndUpdate(
    driverFilter,
    { $set: { isOnRide: occupyDriver } },
    { new: true },
  );

  if (!claimedDriver) {
    // Losing the claim after passing the checks above means another ride took
    // this driver in the intervening milliseconds. That is the race the filter
    // exists to win, not a misconfiguration, so it says so plainly.
    throw new ApiError(409, 'Another ride was accepted a moment before this one');
  }

  // Then claim the ride. Same idea: the filter pins it to an unassigned,
  // still-searching ride, so the second driver to arrive gets no document back.
  const acceptedRide = await Ride.findOneAndUpdate(
    { _id: rideId, status: RIDE_STATUS.SEARCHING, driverId: null },
    {
      $set: {
        driverId: claimedDriver._id,
        status: RIDE_STATUS.ACCEPTED,
        liveStatus: RIDE_LIVE_STATUS.ACCEPTED,
        acceptedAt: new Date(),
        ...driverLocationSeed(claimedDriver),
      },
    },
    { new: true },
  );

  if (!acceptedRide) {
    // Someone else won the race between the two claims. Release this driver so
    // they keep receiving offers instead of being stuck marked as on a trip.
    if (occupyDriver) {
      await Driver.updateOne(
        { _id: claimedDriver._id, isOnRide: true },
        { $set: { isOnRide: false } },
      ).catch(() => null);
    }
    throw new ApiError(409, 'Ride is no longer available for acceptance');
  }

  await syncDeliveryWithRide(acceptedRide);

  return acceptedRide;
};

/// Admin picks the driver for a ride (scheduled rides nobody booked a gig for). Unlike a driver accepting,
/// the driver may be offline right now and is not required to be free at this moment: a scheduled trip
/// does not occupy them until it is due. Conflicts with their other scheduled trips still apply.
export const adminAssignRideToDriver = async ({ rideId, driverId }) => {
  const ride = await Ride.findOne({ _id: rideId, status: RIDE_STATUS.SEARCHING, driverId: null });
  if (!ride) {
    throw new ApiError(409, 'This ride is no longer waiting for a driver');
  }
  const driver = await Driver.findOne({ _id: driverId, deliveryServices: 'taxi' });
  if (!driver || driver.status === 'rejected' || driver.status === 'blocked') {
    throw new ApiError(409, 'This driver is not available for taxi rides');
  }
  const conflicting = await findDriverConflictingScheduledRide({ driverId: driver._id, ride, excludeRideId: ride._id });
  if (conflicting) {
    throw new ApiError(409, 'Driver already has another scheduled trip in a similar time range');
  }
  const occupyDriver = !isRideScheduledForFuture(ride);
  if (occupyDriver) {
    const claimed = await Driver.findOneAndUpdate({ _id: driver._id, isOnRide: { $ne: true } }, { $set: { isOnRide: true } }, { new: true });
    if (!claimed) {
      throw new ApiError(409, 'Driver is on another trip right now');
    }
  }
  const accepted = await Ride.findOneAndUpdate(
    { _id: rideId, status: RIDE_STATUS.SEARCHING, driverId: null },
    {
      $set: {
        driverId: driver._id,
        status: RIDE_STATUS.ACCEPTED,
        liveStatus: RIDE_LIVE_STATUS.ACCEPTED,
        acceptedAt: new Date(),
        assignedByAdmin: true,
        'adminAssign.required': false,
        ...driverLocationSeed(driver),
      },
    },
    { new: true },
  );
  if (!accepted) {
    if (occupyDriver) await Driver.updateOne({ _id: driver._id, isOnRide: true }, { $set: { isOnRide: false } }).catch(() => null);
    throw new ApiError(409, 'Ride is no longer available for assignment');
  }
  await syncDeliveryWithRide(accepted);
  return accepted;
};

const rideStatusConfig = {
  [RIDE_LIVE_STATUS.ACCEPTED]: {
    persistedStatus: RIDE_STATUS.ACCEPTED,
    allowedCurrent: [RIDE_LIVE_STATUS.ACCEPTED, RIDE_LIVE_STATUS.ARRIVING],
  },
  [RIDE_LIVE_STATUS.ARRIVING]: {
    persistedStatus: RIDE_STATUS.ACCEPTED,
    allowedCurrent: [RIDE_LIVE_STATUS.ACCEPTED, RIDE_LIVE_STATUS.ARRIVING],
  },
  [RIDE_LIVE_STATUS.STARTED]: {
    persistedStatus: RIDE_STATUS.ONGOING,
    allowedCurrent: [RIDE_LIVE_STATUS.ACCEPTED, RIDE_LIVE_STATUS.ARRIVING, RIDE_LIVE_STATUS.STARTED],
  },
  [RIDE_LIVE_STATUS.ARRIVED]: {
    persistedStatus: RIDE_STATUS.ONGOING,
    allowedCurrent: [RIDE_LIVE_STATUS.STARTED, RIDE_LIVE_STATUS.ARRIVED],
  },
  [RIDE_LIVE_STATUS.COMPLETED]: {
    persistedStatus: RIDE_STATUS.COMPLETED,
    allowedCurrent: [RIDE_LIVE_STATUS.STARTED, RIDE_LIVE_STATUS.ARRIVED, RIDE_LIVE_STATUS.ARRIVING, RIDE_LIVE_STATUS.ACCEPTED],
  },
};

/// A parcel trip may only move forward once the driver has photographed the
/// parcel at that stage.
///
/// This is the entire point of the proof photos: without the gate a driver
/// could mark a parcel collected, or delivered, having never handled it, and
/// neither sender nor receiver would have any record. Ordinary rides are
/// untouched.
const assertParcelProof = (ride, nextStatus) => {
  if (String(ride?.serviceType || '') !== 'parcel') return;

  const stops = Array.isArray(ride?.parcel?.pickupStops) ? ride.parcel.pickupStops : [];
  if (nextStatus === RIDE_LIVE_STATUS.STARTED) {
    if (stops.length > 1) {
      const pendingPhoto = stops.find((s) => !String(s?.pickupProof?.url || '').trim());
      if (pendingPhoto) {
        throw new ApiError(400, `Upload a parcel photo for Pickup #${Number(pendingPhoto.stopIndex) + 1} before starting`);
      }
      const pendingOtp = stops.find((s) => !s?.otpVerifiedAt);
      if (pendingOtp) {
        throw new ApiError(400, `Verify OTP for Pickup #${Number(pendingOtp.stopIndex) + 1} before starting`);
      }
    } else if (!String(ride?.parcel?.pickupProof?.url || '').trim()) {
      throw new ApiError(400, 'Upload a photo of the parcel before starting the delivery');
    }
  }

  if (nextStatus === RIDE_LIVE_STATUS.COMPLETED && !String(ride?.parcel?.deliveryProof?.url || '').trim()) {
    throw new ApiError(400, 'Upload a photo of the delivered parcel before completing');
  }
};

/// A sender-pays cash parcel is paid at pickup: the trip may not start until
/// the fare is in (cash marked collected, or the company Razorpay link paid).
/// Without this a rider could start, and the fare was then asked of the receiver.
const SENDER_PAID_LINK = new Set(['paid', 'captured', 'completed']);
export const assertSenderPaid = (ride, nextStatus) => {
  if (nextStatus !== RIDE_LIVE_STATUS.STARTED) return;
  if (String(ride?.serviceType || '') !== 'parcel') return;
  if (String(ride?.paymentMethod || 'cash').toLowerCase() !== 'cash') return;
  if (String(ride?.parcel?.cashPayer || 'sender') === 'receiver') return;
  const link = ride?.driverPaymentCollection;
  if (ride?.cashCollectedAt || link?.paidAt || SENDER_PAID_LINK.has(String(link?.status || '').toLowerCase())) return;
  const due = rideAmountDue(ride);
  if (due <= 0) return;
  throw new ApiError(409, `Collect ₹${due} from the sender before starting the delivery`);
};

/// Records a parcel proof photo against the ride.
///
/// `stage` is 'pickup' or 'delivery'. For multi-pickup parcels, `stopIndex` (0..2)
/// records the photo on that specific pickup stop as well as mirroring to `parcel.pickupProof`.
export const saveParcelProof = async ({ rideId, driverId, stage, imageUrl, stopIndex }) => {
  const normalizedStage = String(stage || '').trim().toLowerCase();

  if (!['pickup', 'delivery'].includes(normalizedStage)) {
    throw new ApiError(400, 'Proof stage must be pickup or delivery');
  }

  const url = String(imageUrl || '').trim();

  if (!url || url.length > 2048) {
    throw new ApiError(400, 'A parcel photo is required');
  }

  const now = new Date();
  let ride = null;

  if (normalizedStage === 'pickup' && stopIndex !== undefined && stopIndex !== null && stopIndex !== '') {
    const idx = Number(stopIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 2) {
      throw new ApiError(400, 'Invalid pickup stop index');
    }
    const existing = await Ride.findOne({ _id: rideId, driverId, serviceType: 'parcel' }).lean();
    if (!existing) {
      throw new ApiError(404, 'Parcel delivery not found for this driver');
    }
    const stops = Array.isArray(existing?.parcel?.pickupStops) ? existing.parcel.pickupStops : [];
    const targetIdx = stops.findIndex((s) => Number(s.stopIndex) === idx);
    if (stops.length > 0 && targetIdx === -1) {
      throw new ApiError(404, 'Pickup stop not found');
    }
    const setPayload = {
      'parcel.pickupProof.url': url,
      'parcel.pickupProof.at': now,
    };
    if (targetIdx >= 0) {
      setPayload[`parcel.pickupStops.${targetIdx}.pickupProof.url`] = url;
      setPayload[`parcel.pickupStops.${targetIdx}.pickupProof.at`] = now;
    }
    ride = await Ride.findOneAndUpdate(
      { _id: rideId, driverId, serviceType: 'parcel' },
      { $set: setPayload },
      { returnDocument: 'after' },
    );
  } else {
    const field = normalizedStage === 'pickup' ? 'parcel.pickupProof' : 'parcel.deliveryProof';
    ride = await Ride.findOneAndUpdate(
      { _id: rideId, driverId, serviceType: 'parcel' },
      { $set: { [field + '.url']: url, [field + '.at']: now } },
      { returnDocument: 'after' },
    );
  }

  if (!ride) {
    throw new ApiError(404, 'Parcel delivery not found for this driver');
  }

  await syncDeliveryWithRide(ride);

  return ride;
};

export const updateRideLifecycle = async ({ rideId, driverId, nextStatus, paymentMethod, collectedVia }) => {
  const config = rideStatusConfig[nextStatus];

  if (!config) {
    throw new ApiError(400, 'Unsupported ride status');
  }

  const ride = await Ride.findOne({ _id: rideId, driverId });

  if (!ride) {
    throw new ApiError(404, 'Assigned ride not found');
  }

  assertParcelProof(ride, nextStatus);
  assertSenderPaid(ride, nextStatus);

  if (!config.allowedCurrent.includes(ride.liveStatus)) {
    throw new ApiError(409, `Ride cannot move from ${ride.liveStatus} to ${nextStatus}`);
  }

  ride.liveStatus = nextStatus;
  ride.status = config.persistedStatus;

  if (nextStatus === RIDE_LIVE_STATUS.ACCEPTED) {
    ride.arrivedAt = null;
  }

  if (nextStatus === RIDE_LIVE_STATUS.ARRIVING && !ride.arrivedAt) {
    ride.arrivedAt = new Date();
  }

  if (nextStatus === RIDE_LIVE_STATUS.STARTED && !ride.startedAt) {
    ride.startedAt = new Date();
  }

  const normalizedCollectedVia = collectedVia !== undefined && collectedVia !== null
    ? String(collectedVia).trim().toLowerCase()
    : '';

  // A rider who already paid the fare online in the app: the money reached ZI
  // CAB and the driver's wallet, so whatever the driver taps it is recorded as
  // online. Settlement stays cash-like either way (see verifyRazorpayRideFare).
  const paidOnlineByRider = ride.driverPaymentCollection?.source === 'rider_fare_online'
    && String(ride.driverPaymentCollection?.status || '').toLowerCase() === 'paid';

  if (paidOnlineByRider) {
    ride.collectedVia = 'online';
    ride.paymentMethod = 'online';
  } else if (['cash', 'upi'].includes(normalizedCollectedVia)) {
    // Driver collected the fare directly — cash in hand, or into their own UPI
    // via their personal QR. Either way the money never reached the platform,
    // so settlement must be cash-like (commission deducted from the driver's
    // wallet). We record the real tender in collectedVia but force
    // paymentMethod to 'cash' so settleCompletedRideWallet treats it correctly.
    ride.collectedVia = normalizedCollectedVia;
    ride.paymentMethod = 'cash';
  } else if (paymentMethod !== undefined && paymentMethod !== null && String(paymentMethod).trim()) {
    ride.paymentMethod = normalizeRidePaymentMethod(paymentMethod);
  }

  // Nothing is saved yet: an online ride stays open until it is paid in the app, on the QR, or in cash.
  if (nextStatus === RIDE_LIVE_STATUS.COMPLETED && isFareAwaitingPayment(ride)) {
    const error = new ApiError(409, `Customer has not paid ₹${rideAmountDue(ride)} yet. Take the payment first: show the QR or collect cash.`);
    error.code = 'PAYMENT_PENDING';
    throw error;
  }

  if (nextStatus === RIDE_LIVE_STATUS.COMPLETED) {
    ride.completedAt = new Date();
    await applyParcelWaitingCharge(ride);
  }

  await ride.save();
  await syncDeliveryWithRide(ride);

  let walletUpdate = null;

  if (nextStatus === RIDE_LIVE_STATUS.COMPLETED) {
    await Promise.all([
      User.updateOne({ _id: ride.userId, currentRideId: ride._id }, { currentRideId: null }),
      Driver.findByIdAndUpdate(driverId, { isOnRide: false }),
    ]);

    walletUpdate = await settleCompletedRideWallet({ rideId: ride._id });
    await creditRideMembership(ride);
    // COD that ended cheaper than its advance: the difference goes back to the wallet (the sweep retries a failure).
    if (hasCod(ride)) {
      import('./dispatchService.js')
        .then(({ refundCodAdvanceExcess }) => refundCodAdvanceExcess(ride._id))
        .catch((error) => console.error('COD advance excess refund failed', error?.message || error));
    }
    const settledRide = await Ride.findById(ride._id).select('completedAt driverEarnings estimatedDistanceMeters');

    await incrementDriverTodaySummaryForCompletedRide({
      driverId,
      completedAt: settledRide?.completedAt || ride.completedAt,
      // On hold until the customer pays; settleRideAfterPayment adds it then.
      driverEarnings: walletUpdate?.onHold ? 0 : settledRide?.driverEarnings,
      distanceMeters: settledRide?.estimatedDistanceMeters,
    });

    // Deliberately not awaited: the driver's "complete ride" tap should not wait
    // on an SMTP round trip, and a mail failure must not fail the completion.
    // sendRideInvoiceEmail resolves with {sent:false, reason} rather than throwing.
    sendRideInvoiceEmail({ rideId: ride._id }).then((result) => {
      if (!result.sent && result.reason !== 'no-customer-email') {
        console.warn('[invoice] not sent for ride', String(ride._id), '-', result.reason);
      }
    });
  }

  const populatedRide = await populateRideRealtime(ride._id);
  populatedRide.$locals.walletUpdate = walletUpdate;

  return populatedRide;
};

export const updateRideDriverLocation = async ({ rideId, driverId, coordinates, heading = null, speed = null }) => {
  const normalizedCoords = normalizePoint(coordinates, 'coordinates');
  const nextDriverLocation = {
    type: 'Point',
    coordinates: normalizedCoords,
    heading: Number.isFinite(Number(heading)) ? Number(heading) : null,
    speed: Number.isFinite(Number(speed)) ? Number(speed) : null,
    updatedAt: new Date(),
  };
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, driverId },
    {
      $set: {
        lastDriverLocation: nextDriverLocation,
      },
    },
    {
      returnDocument: 'after',
      projection: {
        _id: 1,
        lastDriverLocation: 1,
      },
    },
  ).lean();

  if (!ride) {
    throw new ApiError(404, 'Assigned ride not found');
  }

  return {
    rideId: String(ride._id),
    coordinates: ride.lastDriverLocation?.coordinates || normalizedCoords,
    heading: ride.lastDriverLocation.heading,
    speed: ride.lastDriverLocation.speed,
    updatedAt: ride.lastDriverLocation.updatedAt,
  };
};

export const listRideBidsForUser = async ({ rideId, userId }) => {
  const ride = await Ride.findOne({ _id: rideId, userId }).select(
    '_id userId status liveStatus fare baseFare bookingMode pricingNegotiationMode biddingStatus bidStepAmount bidFloorFare userMaxBidFare bidCeilingMaxFare fareIncreaseWaitMinutes nextFareIncreaseAt acceptedBidId',
  );

  if (!ride) {
    throw new ApiError(404, 'Ride not found');
  }

  const bids = await RideBid.find({ rideId: ride._id })
    .populate('driverId', 'name phone profileImage profilePhoto vehicleName vehicleType vehicleNumber vehicleColor vehicleMake vehicleModel rating')
    .sort({ bidFare: 1, createdAt: 1 });

  return {
    ride: serializeRideRealtime(ride),
    bids: bids.map(serializeRideBid),
  };
};

export const submitRideBid = async ({ rideId, driverId, bidFare }) => {
  const ride = await Ride.findById(rideId).select(
    '_id userId driverId vehicleTypeId dispatchVehicleTypeIds status liveStatus fare baseFare bookingMode pricingNegotiationMode biddingStatus bidStepAmount bidFloorFare userMaxBidFare bidCeilingMaxFare',
  );

  if (!ride) {
    throw new ApiError(404, 'Ride not found');
  }

  if (ride.status !== RIDE_STATUS.SEARCHING || ride.liveStatus !== RIDE_LIVE_STATUS.SEARCHING) {
    throw new ApiError(409, 'Ride is no longer open for bidding');
  }

  if (ride.pricingNegotiationMode !== 'driver_bid' || ride.bookingMode !== 'bidding' || ride.biddingStatus !== 'open') {
    throw new ApiError(409, 'Ride is not open for bidding');
  }

  const driverVehicleFilter = await buildDriverVehicleAcceptFilter(ride);
  const driver = await Driver.findOne({
    _id: driverId,
    availabilityStatus: 'online',
    isOnRide: { $ne: true },
    deliveryServices: 'taxi',
    ...driverVehicleFilter,
  }).select('name phone profilePhoto vehicleType vehicleNumber vehicleName rating');

  if (!driver) {
    throw new ApiError(409, 'Driver is unavailable to bid on this ride');
  }

  const blockedDriverIds = await getDriverIdsBlockedByUpcomingScheduledRides([driverId]);
  if (blockedDriverIds.has(String(driverId))) {
    throw new ApiError(409, 'Driver is blocked from new rides within 30 minutes of a scheduled trip');
  }

  const conflictingScheduledRide = await findDriverConflictingScheduledRide({
    driverId,
    ride,
  });
  if (conflictingScheduledRide) {
    throw new ApiError(409, 'Driver already has another scheduled trip in a similar time range');
  }

  const normalizedBid = normalizeRideBidAmount({ ride, bidFare });

  const bid = await RideBid.findOneAndUpdate(
    { rideId: ride._id, driverId },
    {
      rideId: ride._id,
      userId: ride.userId,
      driverId,
      bidFare: normalizedBid.bidFare,
      incrementAmount: normalizedBid.incrementAmount,
      status: 'pending',
    },
    {
      upsert: true,
      returnDocument: 'after',
      setDefaultsOnInsert: true,
    },
  ).populate('driverId', 'name phone profileImage profilePhoto vehicleName vehicleType vehicleNumber vehicleColor vehicleMake vehicleModel rating');

  return {
    ride: serializeRideRealtime(ride),
    bid: serializeRideBid(bid),
  };
};

export const increaseRideBidCeiling = async ({ rideId, userId, incrementSteps = 1 }) => {
  const ride = await Ride.findOne({
    _id: rideId,
    userId,
    status: RIDE_STATUS.SEARCHING,
    liveStatus: RIDE_LIVE_STATUS.SEARCHING,
  });

  if (!ride) {
    throw new ApiError(404, 'Active ride not found');
  }

  const safeSteps = Math.max(1, Math.round(Number(incrementSteps || 1)));
  const safeStepAmount = normalizeBidStepAmount(ride.bidStepAmount);
  if (ride.pricingNegotiationMode === 'driver_bid') {
    if (ride.bookingMode !== 'bidding' || ride.biddingStatus !== 'open') {
      throw new ApiError(409, 'Ride is not open for bid increases');
    }

    const nextUserMaxBidFare = Math.max(
      Number(ride.baseFare || ride.fare || 0),
      Number(ride.userMaxBidFare || ride.fare || 0) + (safeSteps * safeStepAmount),
    );
    const updatedRide = await Ride.findOneAndUpdate(
      {
        _id: rideId,
        userId,
        status: RIDE_STATUS.SEARCHING,
        liveStatus: RIDE_LIVE_STATUS.SEARCHING,
        bookingMode: 'bidding',
        biddingStatus: 'open',
        pricingNegotiationMode: 'driver_bid',
      },
      {
        $set: {
          userMaxBidFare: nextUserMaxBidFare,
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      },
    );

    if (!updatedRide) {
      throw new ApiError(409, 'Ride is not open for bid increases');
    }

    return serializeRideRealtime(updatedRide);
  }

  if (ride.pricingNegotiationMode !== 'user_increment_only') {
    throw new ApiError(409, 'Ride is not open for fare increases');
  }

  const nextFareIncreaseAt = ride.nextFareIncreaseAt ? new Date(ride.nextFareIncreaseAt) : null;
  if (nextFareIncreaseAt && nextFareIncreaseAt.getTime() > Date.now()) {
    throw new ApiError(409, 'Fare can be increased after the waiting time completes');
  }

  const currentFare = Math.max(0, Number(ride.fare || ride.baseFare || 0));
  const maxAllowedFare = Math.max(currentFare, Number(ride.bidCeilingMaxFare || ride.userMaxBidFare || currentFare));
  if (currentFare >= maxAllowedFare) {
    throw new ApiError(409, 'Fare is already at the configured ceiling');
  }

  const nextFare = Math.min(maxAllowedFare, currentFare + (safeSteps * safeStepAmount));
  const waitMinutes = Math.max(0, Math.round(Number(ride.fareIncreaseWaitMinutes || 0)));
  const updatedRide = await Ride.findOneAndUpdate(
    {
      _id: rideId,
      userId,
      status: RIDE_STATUS.SEARCHING,
      liveStatus: RIDE_LIVE_STATUS.SEARCHING,
      pricingNegotiationMode: 'user_increment_only',
    },
    {
      $set: {
        fare: nextFare,
        userMaxBidFare: nextFare,
        nextFareIncreaseAt: waitMinutes > 0 ? new Date(Date.now() + waitMinutes * 60 * 1000) : null,
      },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  );

  if (!updatedRide) {
    throw new ApiError(409, 'Ride is not open for fare increases');
  }

  return serializeRideRealtime(updatedRide);
};

export const acceptRideBidAssignment = async ({ rideId, bidId, userId }) => {
  let lastError = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const session = await mongoose.startSession();

    try {
      session.startTransaction();

      const ride = await Ride.findOne({
        _id: rideId,
        userId,
        status: RIDE_STATUS.SEARCHING,
        liveStatus: RIDE_LIVE_STATUS.SEARCHING,
        bookingMode: 'bidding',
        biddingStatus: 'open',
        driverId: null,
      }).session(session);

      if (!ride) {
        throw new ApiError(409, 'Ride is no longer available for bid acceptance');
      }

      const bid = await RideBid.findOne({
        _id: bidId,
        rideId: ride._id,
        status: 'pending',
      }).session(session);

      if (!bid) {
        throw new ApiError(404, 'Bid not found');
      }

      const driverVehicleFilter = await buildDriverVehicleAcceptFilter(ride);
      const driver = await Driver.findOne({
        _id: bid.driverId,
        availabilityStatus: 'online',
        isOnRide: { $ne: true },
        deliveryServices: 'taxi',
        ...driverVehicleFilter,
      }).session(session);

      if (!driver) {
        throw new ApiError(409, 'Driver is unavailable to accept this bid');
      }

      const blockedDriverIds = await getDriverIdsBlockedByUpcomingScheduledRides([String(bid.driverId || '')], { session });
      if (blockedDriverIds.has(String(bid.driverId || ''))) {
        throw new ApiError(409, 'Driver is blocked from new rides within 30 minutes of a scheduled trip');
      }

      const conflictingScheduledRide = await findDriverConflictingScheduledRide({
        driverId: String(bid.driverId || ''),
        ride,
        excludeRideId: ride._id,
        session,
      });
      if (conflictingScheduledRide) {
        throw new ApiError(409, 'Driver already has another scheduled trip in a similar time range');
      }

      await ensureDriverWalletCanAcceptRide(driver, { session, ride });

      ride.driverId = driver._id;
      ride.fare = Number(bid.bidFare || ride.fare || 0);
      ride.acceptedBidId = bid._id;
      ride.status = RIDE_STATUS.ACCEPTED;
      ride.liveStatus = RIDE_LIVE_STATUS.ACCEPTED;
      ride.biddingStatus = 'accepted';
      ride.acceptedAt = new Date();
      Object.assign(ride, driverLocationSeed(driver));
      driver.isOnRide = !isRideScheduledForFuture(ride);
      bid.status = 'accepted';

      await ride.save({ session });
      await driver.save({ session });
      await bid.save({ session });
      await RideBid.updateMany(
        {
          rideId: ride._id,
          _id: { $ne: bid._id },
          status: 'pending',
        },
        { status: 'rejected' },
        { session },
      );

      await session.commitTransaction();
      await syncDeliveryWithRide(ride);

      return ride;
    } catch (error) {
      lastError = error;
      await session.abortTransaction();

      const isTransient =
        typeof error?.hasErrorLabel === 'function' &&
        (error.hasErrorLabel('TransientTransactionError') || error.hasErrorLabel('UnknownTransactionCommitResult'));

      if (!isTransient || attempt === 2) {
        throw error;
      }
    } finally {
      session.endSession();
    }
  }

  throw lastError || new ApiError(500, 'Failed to accept ride bid');
};

export const submitRideFeedback = async ({ rideId, userId, rating, comment = '', tipAmount = 0 }) => {
  const numericRating = Number(rating);
  const numericTip = Number(tipAmount || 0);

  if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
    throw new ApiError(400, 'rating must be an integer between 1 and 5');
  }

  if (!Number.isFinite(numericTip) || numericTip < 0) {
    throw new ApiError(400, 'tipAmount must be zero or greater');
  }

  const tipSettings = await getTipSettings();
  const tipsEnabled = String(tipSettings.enable_tips || '1') === '1';
  const minimumTipAmount = Number(tipSettings.min_tip_amount || 0);

  if (!tipsEnabled && numericTip > 0) {
    throw new ApiError(400, 'Tips are currently disabled');
  }

  if (
    tipsEnabled &&
    numericTip > 0 &&
    Number.isFinite(minimumTipAmount) &&
    minimumTipAmount > 0 &&
    numericTip < minimumTipAmount
  ) {
    throw new ApiError(400, `tipAmount must be at least ${minimumTipAmount}`);
  }

  const ride = await Ride.findOne({
    _id: rideId,
    userId,
    status: RIDE_STATUS.COMPLETED,
  });

  if (!ride) {
    throw new ApiError(404, 'Completed ride not found');
  }

  if (!ride.driverId) {
    throw new ApiError(409, 'Ride has no assigned driver');
  }

  if (ride.feedback?.submittedAt) {
    throw new ApiError(409, 'Feedback already submitted for this ride');
  }

  const driver = await Driver.findById(ride.driverId);

  if (!driver) {
    throw new ApiError(404, 'Driver not found');
  }

  ride.feedback = {
    rating: numericRating,
    comment: String(comment || '').trim(),
    tipAmount: numericTip,
    submittedAt: new Date(),
  };

  driver.ratingCount = Number(driver.ratingCount || 0) + 1;
  driver.totalRatingScore = Number(driver.totalRatingScore || 0) + numericRating;
  driver.rating = Number((driver.totalRatingScore / driver.ratingCount).toFixed(1));

  await Promise.all([ride.save(), driver.save()]);

  return populateRideRealtime(ride._id);
};
