import { refuseIfComingSoon } from '../../../common/serviceLaunch/serviceLaunch.service.js';
import { Router } from 'express';
import { asyncHandler } from '../../../../utils/asyncHandler.js';
import { authenticate } from '../../middlewares/authMiddleware.js';
import {
  availableDriversRateLimit,
  paymentOrderRateLimit,
  rideCreationRateLimit,
} from '../../middlewares/rateLimitMiddleware.js';
import {
  acceptRideBid,
  createRazorpayRideCompletionOrder,
  createRazorpayRideFareOrder,
  verifyRazorpayRideFare,
  cancelRide,
  createRazorpayRideTipOrder,
  createRide,
  getRideBids,
  getRideAppTipSettings,
  getRideBiddingSettings,
  getMyActiveRide,
  getRideById,
  getRideInvoice,
  listMyRides,
  listAvailableDrivers,
  listPopularPlaces,
  payRideCompletionWithWallet,
  payRideFareWithWallet,
  getOutstationQuote,
  submitRideReview,
  updateRideBidCeiling,
  updateRideStatus,
  uploadParcelProof,
  verifyRazorpayRideCompletion,
  verifyRazorpayRideTip,
  verifyCodAdvance,
} from '../controllers/rideController.js';

export const rideRouter = Router();

// A parcel can also be booked through this route.
const serviceOf = (req) => (String(req.body?.serviceType || '').toLowerCase() === 'parcel' ? 'parcel' : 'taxi');
rideRouter.post('/', authenticate(['user']), refuseIfComingSoon(serviceOf), rideCreationRateLimit, asyncHandler(createRide));
rideRouter.post('/outstation-quote', authenticate(['user']), availableDriversRateLimit, asyncHandler(getOutstationQuote));
// COD booking, step 2: verify the advance payment and book the ride.
rideRouter.post('/cod-advance/verify', authenticate(['user']), asyncHandler(verifyCodAdvance));
rideRouter.get('/', authenticate(['user', 'driver']), asyncHandler(listMyRides));
rideRouter.get('/app-settings/tip', asyncHandler(getRideAppTipSettings));
rideRouter.get('/app-settings/bidding', asyncHandler(getRideBiddingSettings));
rideRouter.get('/available-drivers', availableDriversRateLimit, asyncHandler(listAvailableDrivers));
// Where-to "Suggested": places many riders go to near the given point.
rideRouter.get('/popular-places', authenticate(['user']), asyncHandler(listPopularPlaces));
rideRouter.get('/active/me', authenticate(['user', 'driver']), asyncHandler(getMyActiveRide));
rideRouter.patch('/:rideId/cancel', authenticate(['user']), asyncHandler(cancelRide));
rideRouter.get('/:rideId/bids', authenticate(['user']), asyncHandler(getRideBids));
rideRouter.patch('/:rideId/bids/ceiling', authenticate(['user']), asyncHandler(updateRideBidCeiling));
rideRouter.post('/:rideId/bids/:bidId/accept', authenticate(['user']), asyncHandler(acceptRideBid));
rideRouter.get('/:rideId/invoice', authenticate(['user']), asyncHandler(getRideInvoice));
rideRouter.get('/:rideId', authenticate(['user', 'driver']), asyncHandler(getRideById));
rideRouter.patch('/:rideId/status', authenticate(['driver']), asyncHandler(updateRideStatus));
// Parcel handover photos. The delivery cannot start or complete without them.
rideRouter.post('/:rideId/parcel-proof', authenticate(['driver']), asyncHandler(uploadParcelProof));
rideRouter.post('/:rideId/complete-payment/razorpay/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createRazorpayRideCompletionOrder));
rideRouter.post('/:rideId/complete-payment/razorpay/verify', authenticate(['user']), asyncHandler(verifyRazorpayRideCompletion));
rideRouter.post('/:rideId/complete-payment/wallet', authenticate(['user']), asyncHandler(payRideCompletionWithWallet));
// The rider pays a cash ride's fare online (Razorpay) instead of the driver's UPI.
rideRouter.post('/:rideId/fare-payment/razorpay/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createRazorpayRideFareOrder));
rideRouter.post('/:rideId/fare-payment/razorpay/verify', authenticate(['user']), asyncHandler(verifyRazorpayRideFare));
rideRouter.post('/:rideId/fare-payment/wallet', authenticate(['user']), asyncHandler(payRideFareWithWallet));
rideRouter.post('/:rideId/tip/razorpay/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createRazorpayRideTipOrder));
rideRouter.post('/:rideId/tip/razorpay/verify', authenticate(['user']), asyncHandler(verifyRazorpayRideTip));
rideRouter.patch('/:rideId/feedback', authenticate(['user']), asyncHandler(submitRideReview));
