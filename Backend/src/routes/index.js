import { warmWhatsappConnection } from '../utils/whatsapp.js';
import express from 'express';
import { sendResponse } from '../utils/response.js';
import authRoutes from '../core/auth/auth.routes.js';
import deliveryRoutes from '../modules/food/delivery/routes/delivery.routes.js';
import restaurantRoutes from '../modules/food/restaurant/routes/restaurant.routes.js';
import landingRoutes from '../modules/food/landing/routes/landing.routes.js';
import {
  getPublicDiningCategories,
  getPublicDiningRestaurants,
  getPublicDiningHome,
} from '../modules/food/dining/controllers/diningPublic.controller.js';
import uploadRoutes from '../modules/uploads/routes/upload.routes.js';
import restaurantAdminRoutes from '../modules/food/admin/routes/admin.routes.js';
import adminAccessRoutes from '../core/admin/adminAccess.routes.js';
import { adminAccessGuard } from '../core/admin/adminAccess.middleware.js';
import { gigAdminRouter, gigRiderRouter } from '../modules/common/gigs/gig.routes.js';
import { partnerPolicyAdminRouter, partnerPolicyPublicRouter } from '../modules/common/partnerPolicy/partnerPolicy.routes.js';
import { adminRouter as membershipAdminRouter, userRouter as membershipUserRouter } from '../core/membership/membership.routes.js';
import { codAdminRouter, codPublicRouter } from '../modules/common/cod/cod.routes.js';
import accountDeletionAdminRoutes from '../core/accountDeletion/accountDeletion.admin.routes.js';
import itemReviewsAdminRoutes from '../core/ratings/orderItemReview.admin.routes.js';
import { loginRoles as adminLoginRolesController } from '../core/admin/adminAccess.controller.js';
import quickCommerceAdminRoutes from '../modules/quick-commerce/routes/admin.routes.js';
import quickCommerceRoutes from '../modules/quick-commerce/routes/quick-commerce.routes.js';
import quickCommerceSellerRoutes from '../modules/quick-commerce/seller/routes/seller.routes.js';
import quickCommerceDeliveryRoutes from '../modules/quick-commerce/delivery/quickDelivery.routes.js';
import commonOnboardingFeeRoutes from '../modules/common/routes/onboardingFee.routes.js';
import commonMapsRoutes from '../modules/common/routes/maps.routes.js';
import { landingPagePublicRouter, landingPageAdminRouter } from '../modules/common/routes/landingPage.routes.js';
import { homeConfigPublicRouter, homeConfigAdminRouter } from '../modules/common/routes/homeConfig.routes.js';
import userRoutes from '../modules/food/user/routes/user.routes.js';
import orderUserRoutes from '../modules/food/orders/routes/order.routes.user.js';
import diningUserRoutes from '../modules/food/dining/routes/dining.routes.user.js';
import paymentRoutes from '../core/payments/payment.routes.js';
import fcmRoutes from '../core/notifications/fcm.routes.js';
import notificationRoutes from '../core/notifications/notification.routes.js';
import chatRoutes from '../modules/food/chat/routes/chat.routes.js';
import quickCommerceChatRoutes from '../modules/quick-commerce/chat/routes/chat.routes.js';
import supportChatRoutes from '../core/supportChat/supportChat.routes.js';
import { authMiddleware, optionalAuthMiddleware } from '../core/auth/auth.middleware.js';
import { serviceLaunchPublic } from '../modules/common/serviceLaunch/serviceLaunch.service.js';
import { launchingSoonPublicController, launchingSoonRequestStatus, launchingSoonRequestSave } from '../modules/common/launchingSoon/launchingSoon.service.js';
import { crashReportIngest, crashReportLimiter } from '../modules/common/crashReport/crashReport.service.js';
import * as businessSettingsController from '../modules/food/admin/controllers/businessSettings.controller.js';
import { getTipsConfig as getFoodTipsConfig, getOfferBannersPublic } from '../modules/food/admin/controllers/admin.controller.js';
import { requireRoles } from '../core/roles/role.middleware.js';
import { getQueuesController } from '../controllers/admin.controller.js';
import { getPublicEnvController } from '../modules/food/landing/controllers/publicEnv.controller.js';
import webhookRoutes from '../core/payments/routes/webhook.routes.js'; // ✅ NEW
import searchRoutes from '../modules/food/search/routes/search.routes.js';
import masterProfileRoutes from '../core/profile/profile.routes.js';
import identityRoutes from '../core/identity/identity.routes.js';
import driverOnboardingRoutes from '../core/identity/driverOnboarding.routes.js';
import driverModeRoutes from '../core/identity/driverMode.routes.js';
import { cacheResponse, invalidateCacheOnWrite } from '../middleware/cache.js';
import locationRoutes from '../core/location/routes/location.routes.js';

const router = express.Router();

// ... (previous routes)

router.get('/v1/launching-soon', optionalAuthMiddleware, launchingSoonPublicController);
router.get('/v1/service-launch', serviceLaunchPublic);
router.get('/v1/launching-soon/request', authMiddleware, launchingSoonRequestStatus);
router.post('/v1/launching-soon/request', authMiddleware, launchingSoonRequestSave);
// Mobile apps report crashes here (also before login, hence optional auth)
router.post('/v1/crash-reports', crashReportLimiter, optionalAuthMiddleware, crashReportIngest);

router.get('/v1/health', (req, res) => {
    res.status(200).json({ status: 'UP', message: 'Server is healthy' });
});

// Food-prefixed auth routes (preferred)
router.use('/v1/food/auth', authRoutes);

// Backward-compatible auth routes (legacy)
router.use('/v1/auth', authRoutes);

// Unified identity-based auth (new). One pair of endpoints serves both
// customers and drivers. Legacy endpoints above stay
// alive during the migration window.
router.use('/v1/auth', identityRoutes);

// Driver onboarding wizard + capability enable. Token issued by /verify-otp
// with role=DRIVER works here.
router.use('/v1/driver/onboarding', driverOnboardingRoutes);
router.use('/v1/driver', driverModeRoutes);
router.use('/v1/food/delivery', deliveryRoutes);
router.use('/v1/food/restaurant', restaurantRoutes);
// Landing & hero-banners for Food user app (paths start with /food/hero-banners/...)
router.use('/v1/food', landingRoutes);
router.use('/v1/food/search', searchRoutes);
router.get('/v1/food/dining/home/public', cacheResponse(120, 'food_dining'), getPublicDiningHome);
router.get('/v1/food/dining/categories/public', cacheResponse(300, 'food_dining'), getPublicDiningCategories);
router.get('/v1/food/dining/restaurants/public', cacheResponse(120, 'food_dining'), getPublicDiningRestaurants);
router.use('/v1/uploads', authMiddleware, uploadRoutes);

// Mark business-settings/public as truly public (must be before protected admin block)
router.get('/v1/food/admin/business-settings/public', businessSettingsController.getBusinessSettings);
router.get('/v1/food/tips/config', getFoodTipsConfig);
router.get('/v1/food/offer-banners/public', getOfferBannersPublic);

// Employee / role management (main admin only) and the page-based access guard on every admin API.
router.get('/v1/auth/admin/login-roles', adminLoginRolesController);
router.use('/v1/common/admin/access', authMiddleware, requireRoles('ADMIN'), adminAccessRoutes);
router.use('/v1/partner-policy/admin', partnerPolicyAdminRouter);
router.use('/v1/partner-policy', partnerPolicyPublicRouter);
router.use('/v1/gigs/admin', gigAdminRouter);
router.use('/v1/gigs/rider', gigRiderRouter);
// The customer app asks this on its home screen. There is no cashback scheme, so it is always off.
router.get('/v1/food/admin/cashback-settings/public', (_req, res) => sendResponse(res, 200, 'Cashback settings fetched', {
    cashbackSettings: { isEnabled: false, cashbackType: 'percentage', cashbackValue: 0, minOrderValue: 0, maxCashback: 0, firstOrderOnly: false, perUserLimit: 0 },
}));
router.use('/v1/food/admin', authMiddleware, requireRoles('ADMIN'), adminAccessGuard, restaurantAdminRoutes);
router.use('/v1/quick-commerce/admin', invalidateCacheOnWrite('qc_*'));
router.use('/v1/seller', invalidateCacheOnWrite('qc_*'));
router.use('/v1/quick-commerce/admin', authMiddleware, requireRoles('ADMIN'), adminAccessGuard, quickCommerceAdminRoutes);
router.use('/v1/quick-commerce/delivery', quickCommerceDeliveryRoutes);
// Must be mounted before the generic '/v1/quick-commerce' router below, or that router's own
// unmatched-path handling would intercept /v1/quick-commerce/chat/* requests first.
router.use('/v1/quick-commerce/chat', authMiddleware, requireRoles('USER', 'DELIVERY_PARTNER', 'ADMIN'), quickCommerceChatRoutes);
router.use('/v1/quick-commerce', quickCommerceRoutes);
router.use('/v1/seller', quickCommerceSellerRoutes);
router.use('/v1/common/onboarding-fees', commonOnboardingFeeRoutes);
router.use('/v1/common/maps', commonMapsRoutes);
// A login screen opened: get the WhatsApp OTP connection ready (public, cheap, one shared loop).
router.post('/v1/common/otp/warm', (req, res) => { warmWhatsappConnection(); res.json({ success: true }); });
router.use('/v1/common/home-config', homeConfigPublicRouter);
router.use('/v1/common/landing-page', landingPagePublicRouter);
router.use('/v1/common/admin/landing-page', authMiddleware, requireRoles('ADMIN'), adminAccessGuard, landingPageAdminRouter);
router.use('/v1/common/payment-options', codPublicRouter);
// Membership plans: customers (Food, Marketplace, Taxi share one account) and admin.
router.use('/v1/membership/admin', authMiddleware, requireRoles('ADMIN'), adminAccessGuard, membershipAdminRouter);
router.use('/v1/membership', authMiddleware, requireRoles('USER'), membershipUserRouter);
router.use('/v1/common/admin/cod-settings', authMiddleware, requireRoles('ADMIN'), adminAccessGuard, codAdminRouter);
// Deleted accounts (user / seller / restaurant / driver) for the admin.
router.use('/v1/common/admin/account-deletions', authMiddleware, requireRoles('ADMIN'), adminAccessGuard, accountDeletionAdminRoutes);
// Every dish / product rating customers gave (restaurant and seller scores are built from these).
router.use('/v1/common/admin/item-reviews', authMiddleware, requireRoles('ADMIN'), adminAccessGuard, itemReviewsAdminRoutes);
router.use('/v1/common/admin/home-config', authMiddleware, requireRoles('ADMIN'), adminAccessGuard, homeConfigAdminRouter);
// Taxi (riders + admin): /api/v1/taxi/*. Own router and own error handler. Loaded defensively: a
// problem inside the taxi module must never stop Food / Quick Commerce from starting.
try {
  const { taxiRouter } = await import('../modules/taxi/routes/index.js');
  router.use('/v1/taxi', taxiRouter);
} catch (err) {
  console.error(`[taxi] module not mounted: ${err.message}`);
}
router.use('/v1/food/user', authMiddleware, requireRoles('USER'), userRoutes);
router.use('/v1/profile', authMiddleware, requireRoles('USER'), masterProfileRoutes);

router.use('/v1/food/notifications', authMiddleware, requireRoles('USER', 'RESTAURANT', 'DELIVERY_PARTNER'), notificationRoutes);
// Direct chat between admin and user / seller / restaurant / delivery partner (admin-set chat hours).
router.use('/v1/support-chat', authMiddleware, supportChatRoutes);
router.use('/v1/food/chat', authMiddleware, requireRoles('USER', 'RESTAURANT', 'DELIVERY_PARTNER', 'ADMIN'), chatRoutes);
router.use('/v1/location', authMiddleware, requireRoles('USER', 'RESTAURANT', 'DELIVERY_PARTNER'), locationRoutes);
router.use('/v1/food/orders', authMiddleware, requireRoles('USER'), orderUserRoutes);
router.use('/v1/food/dining', authMiddleware, requireRoles('USER'), diningUserRoutes);
router.use('/v1/food/payments', authMiddleware, paymentRoutes);
router.use('/v1/payments/webhook', webhookRoutes); // ✅ NEW: Public Webhook
router.use('/v1/fcm-tokens', fcmRoutes);
router.use('/fcm-tokens', fcmRoutes);

// router.get('/v1/env/public', getPublicEnvController);
// router.get('/env/public', getPublicEnvController);

router.get('/v1/admin/queues', authMiddleware, requireRoles('ADMIN'), adminAccessGuard, getQueuesController);

export default router;
