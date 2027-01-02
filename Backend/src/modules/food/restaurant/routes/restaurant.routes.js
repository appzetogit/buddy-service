import express from 'express';
import { outletOrderScope } from '../middleware/outletOrderScope.js';
import {
    listOutletsController,
    addOutletController,
    switchOutletController,
    outletAvailabilityController,
    allOutletsAvailabilityController,
    copyMenuController,
    plannedOutletsController,
    removeOutletController,
    getOutletForEditController,
    resubmitOutletController,
} from '../controllers/outlets.controller.js';
import { upload } from '../../../../middleware/upload.js';
import { bulkUpload } from '../../../../middleware/bulkUpload.js';
import { bulkJobStatus } from '../../../common/bulkJob/bulkJob.js';
import {
    bulkUploadFoodsRestaurant,
    bulkUploadAddonsRestaurant,
    downloadFoodTemplateRestaurant,
    exportFoodsRestaurant,
    downloadAddonTemplateRestaurant,
} from '../../shared/bulkImport.controller.js';
import {
    registerRestaurantController,
    listApprovedRestaurantsController,
    getApprovedRestaurantController,
    getPublicFoodsController,
    listPublicOffersController,
    listOffersForRestaurantPageController,
    listDeliverySpeedOptionsController,
    getPublicCheckoutSettingsController,
    listRestaurantOffersController,
    createRestaurantOfferController,
    updateRestaurantOfferController,
    deleteRestaurantOfferController,
    reapplyRestaurantOfferController,
    getRestaurantOfferAnalyticsController,
    getRestaurantOfferUsageHistoryController,
    getCurrentRestaurantController,
    updateRestaurantProfileController,
    updateRestaurantAcceptingOrdersController,
    updateCurrentRestaurantDiningSettingsController,
    uploadRestaurantProfileImageController,
    uploadRestaurantMenuImageController,
    uploadRestaurantCoverImagesController,
    uploadRestaurantMenuImagesController,
    getRestaurantComplaintsController,
    createDiningRequestController,
    getPendingDiningRequestController
} from '../controllers/restaurant.controller.js';
import {
    createRestaurantSupportTicketController,
    listRestaurantSupportTicketsController,
    getRestaurantSupportTicketController
} from '../controllers/supportTicket.controller.js';
import {
    createWithdrawalRequestController,
    listMyWithdrawalsController
} from '../controllers/withdrawal.controller.js';
import {
    listCategoriesController,
    createCategoryController,
    updateCategoryController,
    deleteCategoryController,
    setCategoryVisibilityController
} from '../controllers/restaurantCategory.controller.js';
import { getMenuController, updateMenuController, getPublicRestaurantMenuController } from '../controllers/restaurantMenu.controller.js';
import { getPublicRestaurantAddonsController } from '../controllers/publicAddons.controller.js';
import * as feedbackExperienceController from '../../admin/controllers/feedbackExperience.controller.js';
import {
    getOutletTimingsByRestaurantIdController,
    getCurrentRestaurantOutletTimingsController,
    upsertCurrentRestaurantOutletTimingsController
} from '../controllers/outletTimings.controller.js';
import {
    createRestaurantFoodController,
    bulkCreateRestaurantFoodController,
    updateRestaurantFoodController,
    deleteRestaurantFoodController,
} from '../controllers/restaurantFood.controller.js';
import {
    listAddonsController,
    createAddonController,
    updateAddonController,
    deleteAddonController
} from '../controllers/restaurantAddon.controller.js';
import * as orderController from '../../orders/controllers/order.controller.js';
import { downloadRestaurantMenuPdf, getOrderRejectionReasonsPublic } from '../../admin/controllers/admin.controller.js';
import { getRestaurantMediaController, getRestaurantSubscriptionInvoicesController } from '../controllers/restaurantMisc.controller.js';
import { authMiddleware } from '../../../../core/auth/auth.middleware.js';
import { sendError } from '../../../../utils/response.js';
import { getRestaurantFinanceController, getRestaurantDashboardController, getRestaurantStatementController } from '../controllers/restaurantFinance.controller.js';
import { deleteRestaurantAccountController } from '../controllers/deleteAccount.controller.js';
import {
    getOnboardingProgressController,
    saveOnboardingStepController,
    submitOnboardingController,
} from '../controllers/restaurantOnboarding.controller.js';
import { cacheResponse } from '../../../../middleware/cache.js';
import {
    withFoodCacheInvalidation,
    invalidateAfterRestaurantProfileUpdate,
    invalidateAfterRestaurantMenuMutation,
    invalidateAfterRestaurantCategoryMutation,
} from '../../utils/foodCacheInvalidation.js';
import diningRestaurantRoutes from '../../dining/routes/dining.routes.restaurant.js';
import { verificationHandlers } from '../../../../core/verification/verification.service.js';

const router = express.Router();

const requireRestaurant = (req, res, next) => {
    if (req.user?.role !== 'RESTAURANT') {
        return sendError(res, 403, 'Restaurant access required');
    }
    next();
};

const invProfile = withFoodCacheInvalidation(invalidateAfterRestaurantProfileUpdate);
const invMenu = withFoodCacheInvalidation(invalidateAfterRestaurantMenuMutation);
const invCategory = withFoodCacheInvalidation(invalidateAfterRestaurantCategoryMutation);

const uploadFields = upload.fields([
    { name: 'profileImage', maxCount: 1 },
    { name: 'panImage', maxCount: 1 },
    { name: 'gstImage', maxCount: 1 },
    { name: 'fssaiImage', maxCount: 1 },
    { name: 'menuImages', maxCount: 10 },
    { name: 'menuPdf', maxCount: 1 }
]);

const onboardingUploadFields = upload.fields([
    { name: 'profileImage', maxCount: 1 },
    { name: 'panImage', maxCount: 1 },
    { name: 'gstImage', maxCount: 1 },
    { name: 'fssaiImage', maxCount: 1 },
    { name: 'menuImages', maxCount: 10 }
]);

router.post('/register', uploadFields, registerRestaurantController);

router.get('/onboarding', authMiddleware, requireRestaurant, getOnboardingProgressController);
const ownDocs = verificationHandlers('restaurant', (req) => req.user.userId);
router.get('/verification', authMiddleware, requireRestaurant, ownDocs.get);
router.put('/verification/:key', authMiddleware, requireRestaurant, ownDocs.save);
router.put(
    '/onboarding/step/:step',
    authMiddleware,
    requireRestaurant,
    onboardingUploadFields,
    saveOnboardingStepController
);
router.post(
    '/onboarding/submit',
    authMiddleware,
    requireRestaurant,
    onboardingUploadFields,
    submitOnboardingController
);

router.get('/restaurants', cacheResponse(30, 'restaurants', { roundCoords: true }), listApprovedRestaurantsController);
router.get('/public/foods', cacheResponse(120, 'public_foods', { roundCoords: true }), getPublicFoodsController);
router.get('/restaurants/:id', cacheResponse(30, 'restaurant_detail'), getApprovedRestaurantController);
router.get('/restaurants/:id/menu', cacheResponse(60, 'restaurant_menu'), getPublicRestaurantMenuController);
router.get('/restaurants/:id/outlet-timings', cacheResponse(30, 'restaurant_timings'), getOutletTimingsByRestaurantIdController);
router.get('/restaurants/:id/offers', cacheResponse(120, 'restaurant_offers'), listOffersForRestaurantPageController);
router.get('/offers', cacheResponse(300, 'offers'), listPublicOffersController);
router.get('/delivery-speed-options', cacheResponse(300, 'delivery_speed_options'), listDeliverySpeedOptionsController);
router.get('/checkout-settings/public', cacheResponse(60, 'checkout_settings'), getPublicCheckoutSettingsController);
router.get('/my-offers', authMiddleware, requireRestaurant, listRestaurantOffersController);
router.get('/my-offers/:id/analytics', authMiddleware, requireRestaurant, getRestaurantOfferAnalyticsController);
router.get('/my-offers/:id/history', authMiddleware, requireRestaurant, getRestaurantOfferUsageHistoryController);
router.post('/my-offers', authMiddleware, requireRestaurant, createRestaurantOfferController);
router.patch('/my-offers/:id/reapply', authMiddleware, requireRestaurant, reapplyRestaurantOfferController);
router.patch('/my-offers/:id', authMiddleware, requireRestaurant, updateRestaurantOfferController);
router.delete('/my-offers/:id', authMiddleware, requireRestaurant, deleteRestaurantOfferController);
router.get('/categories/public', cacheResponse(600, 'categories'), listCategoriesController);

router.get('/current', authMiddleware, requireRestaurant, getCurrentRestaurantController);
router.patch('/profile', authMiddleware, requireRestaurant, invProfile, updateRestaurantProfileController);
router.patch('/availability', authMiddleware, requireRestaurant, invProfile, updateRestaurantAcceptingOrdersController);
router.patch('/dining-settings', authMiddleware, requireRestaurant, invProfile, updateCurrentRestaurantDiningSettingsController);
router.post('/dining-settings/request', authMiddleware, requireRestaurant, createDiningRequestController);
router.get('/dining-settings/pending', authMiddleware, requireRestaurant, getPendingDiningRequestController);
router.use('/dining', authMiddleware, requireRestaurant, diningRestaurantRoutes);
router.get('/outlet-timings', authMiddleware, requireRestaurant, getCurrentRestaurantOutletTimingsController);
router.put('/outlet-timings', authMiddleware, requireRestaurant, invMenu, upsertCurrentRestaurantOutletTimingsController);
router.get('/finance/statement', authMiddleware, requireRestaurant, getRestaurantStatementController);
router.get('/finance', authMiddleware, requireRestaurant, getRestaurantFinanceController);
router.get('/billing', authMiddleware, requireRestaurant, async (req, res, next) => {
    try {
        const { getRestaurantBuddyBilling } = await import('../../../common/statement/buddyBilling.service.js');
        const data = await getRestaurantBuddyBilling(req.user.userId, req.query || {});
        return res.status(200).json({ success: true, message: 'Buddy billing fetched', data });
    } catch (error) {
        next(error);
    }
});
// The commission this restaurant pays: its default, and dishes / add-ons with their own rate.
router.get('/commission', authMiddleware, requireRestaurant, async (req, res, next) => {
    try {
        const { getRestaurantItemCommissions } = await import('../../admin/services/itemCommission.service.js');
        const { defaultCommission, items } = await getRestaurantItemCommissions(req.user.userId);
        return res.status(200).json({ success: true, message: 'Commission fetched', data: { defaultCommission, items } });
    } catch (error) {
        next(error);
    }
});
router.get('/dashboard', authMiddleware, requireRestaurant, getRestaurantDashboardController);
router.post('/withdraw', authMiddleware, requireRestaurant, createWithdrawalRequestController);
router.get('/withdrawals', authMiddleware, requireRestaurant, listMyWithdrawalsController);
router.post(
    '/profile/profile-image',
    authMiddleware,
    requireRestaurant,
    upload.single('file'),
    invProfile,
    uploadRestaurantProfileImageController
);
router.post(
    '/profile/menu-image',
    authMiddleware,
    requireRestaurant,
    upload.single('file'),
    invMenu,
    uploadRestaurantMenuImageController
);
router.post(
    '/profile/cover-images',
    authMiddleware,
    requireRestaurant,
    upload.array('files', 20),
    invProfile,
    uploadRestaurantCoverImagesController
);
router.post(
    '/profile/menu-images',
    authMiddleware,
    requireRestaurant,
    upload.array('files', 20),
    invMenu,
    uploadRestaurantMenuImagesController
);

router.get('/categories', authMiddleware, requireRestaurant, listCategoriesController);
router.post('/categories', authMiddleware, requireRestaurant, invCategory, createCategoryController);
router.patch('/categories/:id/visibility', authMiddleware, requireRestaurant, invCategory, setCategoryVisibilityController);
router.patch('/categories/:id', authMiddleware, requireRestaurant, invCategory, updateCategoryController);
router.delete('/categories/:id', authMiddleware, requireRestaurant, invCategory, deleteCategoryController);

router.get('/menu', authMiddleware, requireRestaurant, getMenuController);
router.patch('/menu', authMiddleware, requireRestaurant, invMenu, updateMenuController);

router.post('/feedback-experience', authMiddleware, requireRestaurant, feedbackExperienceController.createFeedbackExperience);

router.get('/restaurants/:id/addons', cacheResponse(600, 'restaurant_addons'), getPublicRestaurantAddonsController);

router.post('/foods', authMiddleware, requireRestaurant, invMenu, createRestaurantFoodController);
router.post('/foods/bulk', authMiddleware, requireRestaurant, invMenu, bulkCreateRestaurantFoodController);
router.get('/foods/bulk-template', authMiddleware, requireRestaurant, downloadFoodTemplateRestaurant);
router.get('/foods/bulk-export', authMiddleware, requireRestaurant, exportFoodsRestaurant);
router.get('/foods/bulk-upload/:jobId', authMiddleware, requireRestaurant, bulkJobStatus);
router.post('/foods/bulk-upload', authMiddleware, requireRestaurant, invMenu, bulkUpload.fields([{ name: 'file', maxCount: 1 }, { name: 'images', maxCount: 300 }]), bulkUploadFoodsRestaurant);
router.patch('/foods/:id', authMiddleware, requireRestaurant, invMenu, updateRestaurantFoodController);
router.delete('/foods/:id', authMiddleware, requireRestaurant, invMenu, deleteRestaurantFoodController);

router.get('/addons', authMiddleware, requireRestaurant, listAddonsController);
router.post('/addons', authMiddleware, requireRestaurant, invMenu, createAddonController);
router.get('/addons/bulk-template', authMiddleware, requireRestaurant, downloadAddonTemplateRestaurant);
router.get('/addons/bulk-upload/:jobId', authMiddleware, requireRestaurant, bulkJobStatus);
router.post('/addons/bulk-upload', authMiddleware, requireRestaurant, invMenu, bulkUpload.fields([{ name: 'file', maxCount: 1 }, { name: 'images', maxCount: 300 }]), bulkUploadAddonsRestaurant);
router.patch('/addons/:id', authMiddleware, requireRestaurant, invMenu, updateAddonController);
router.delete('/addons/:id', authMiddleware, requireRestaurant, invMenu, deleteAddonController);

router.get('/outlets', authMiddleware, requireRestaurant, listOutletsController);
router.post('/outlets', authMiddleware, requireRestaurant, addOutletController);
router.post('/outlets/switch/:id', authMiddleware, requireRestaurant, switchOutletController);
router.patch('/outlets/availability', authMiddleware, requireRestaurant, invProfile, allOutletsAvailabilityController);
router.patch('/outlets/:id/availability', authMiddleware, requireRestaurant, invProfile, outletAvailabilityController);
router.delete('/outlets/:id', authMiddleware, requireRestaurant, removeOutletController);
router.put('/outlets/planned', authMiddleware, requireRestaurant, plannedOutletsController);
router.get('/outlets/:id', authMiddleware, requireRestaurant, getOutletForEditController);
router.put('/outlets/:id', authMiddleware, requireRestaurant, resubmitOutletController);
router.post('/outlets/copy-menu', authMiddleware, requireRestaurant, copyMenuController);

router.get('/orders', authMiddleware, requireRestaurant, orderController.listOrdersRestaurantController);
router.get('/orders/rejection-reasons', authMiddleware, requireRestaurant, getOrderRejectionReasonsPublic);
router.get('/orders/:orderId', authMiddleware, requireRestaurant, outletOrderScope, orderController.getOrderByIdRestaurantController);
router.get('/orders/:orderId/invoice', authMiddleware, requireRestaurant, outletOrderScope, orderController.getOrderInvoiceRestaurantController);
router.post('/orders/:orderId/kot', authMiddleware, requireRestaurant, outletOrderScope, orderController.printOrderKotRestaurantController);
router.patch('/orders/:orderId/status', authMiddleware, requireRestaurant, outletOrderScope, orderController.updateOrderStatusRestaurantController);
router.post('/orders/:orderId/prep-time', authMiddleware, requireRestaurant, outletOrderScope, orderController.extendPrepTimeRestaurantController);
router.post('/orders/:orderId/pickup-complete', authMiddleware, requireRestaurant, outletOrderScope, orderController.completePickupRestaurantController);
router.post('/orders/:orderId/resend-notification', authMiddleware, requireRestaurant, outletOrderScope, orderController.resendDeliveryNotificationRestaurantController);
router.post('/orders/:orderId/delay', authMiddleware, requireRestaurant, outletOrderScope, orderController.reportOrderDelayController);

router.get('/complaints', authMiddleware, requireRestaurant, getRestaurantComplaintsController);
router.post('/support/tickets', authMiddleware, requireRestaurant, createRestaurantSupportTicketController);
router.get('/support/tickets', authMiddleware, requireRestaurant, listRestaurantSupportTicketsController);
router.get('/support/tickets/:id', authMiddleware, requireRestaurant, getRestaurantSupportTicketController);

router.get('/subscription/invoices', authMiddleware, requireRestaurant, getRestaurantSubscriptionInvoicesController);
router.get('/media', authMiddleware, requireRestaurant, getRestaurantMediaController);

router.get('/download-menu-pdf/:id', authMiddleware, (req, res, next) => {
    const isAdmin = req.user?.role === 'ADMIN';
    const isOwner = req.user?.userId === req.params.id;

    if (!isAdmin && !isOwner) {
        return sendError(res, 403, 'You can only download your own restaurant menu PDF');
    }

    downloadRestaurantMenuPdf(req, res, next);
});

router.delete('/account', authMiddleware, requireRestaurant, deleteRestaurantAccountController);

// Ratings customers gave to this restaurant's dishes (its average is built from them): per-dish averages + reviews.
router.get('/dish-ratings', authMiddleware, requireRestaurant, async (req, res, next) => {
    try {
        const { getOwnerRatings } = await import('../../../../core/ratings/orderRatings.service.js');
        const { sendResponse } = await import('../../../../utils/response.js');
        return sendResponse(res, 200, 'Dish ratings', await getOwnerRatings('restaurant', req.user.userId, req.query));
    } catch (error) {
        next(error);
    }
});

export default router;
