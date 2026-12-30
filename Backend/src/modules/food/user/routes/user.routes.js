import express from 'express';
import { sendResponse } from '../../../../utils/response.js';
import { getCashbackHistory, getRefundHistory } from '../services/userWallet.service.js';
import { upload } from '../../../../middleware/upload.js';
import {
    listAddressesController,
    addAddressController,
    updateAddressController,
    deleteAddressController,
    setDefaultAddressController
} from '../controllers/userAddress.controller.js';
import {
    getCurrentUserProfileController,
    updateCurrentUserProfileController,
    uploadCurrentUserProfileImageController
} from '../controllers/userProfile.controller.js';
import {
    getUserWalletController,
    createWalletTopupOrderController,
    verifyWalletTopupPaymentController
} from '../controllers/userWallet.controller.js';
import {
    getUserReferralDetailsController,
    getUserReferralStatsController,
    applyUserReferralController
} from '../controllers/userReferral.controller.js';
import {
    createSafetyEmergencyReportController,
    listMySafetyEmergencyReportsController
} from '../controllers/userSafetyEmergency.controller.js';
import {
    createSupportTicketController,
    listMySupportTicketsController
} from '../controllers/supportTicket.controller.js';
import { deleteUserAccountController } from '../controllers/deleteAccount.controller.js';
import {
    getUserCartController,
    syncUserCartController,
    validateCartRestaurantsController
} from '../controllers/userCart.controller.js';
import { saveUserCurrentLocationController } from '../../../../core/location/location.controller.js';
import { getOrderedRestaurantsController } from '../controllers/userOrderHistory.controller.js';
import {
    getFavoritesController,
    addFavoriteRestaurantController,
    removeFavoriteRestaurantController,
    addFavoriteFoodController,
    removeFavoriteFoodController
} from '../controllers/userFavorites.controller.js';

import {
    createGroupOrderController,
    getGroupOrderController,
    joinGroupOrderController,
    setMyGroupItemsController,
    markGroupOrderPlacedController,
    leaveGroupOrderController
} from '../controllers/groupOrder.controller.js';

const router = express.Router();

const ledger = (load, message) => async (req, res, next) => {
    try {
        return sendResponse(res, 200, message, await load(req.user?.userId, req.query));
    } catch (error) {
        return next(error);
    }
};

router.get('/profile', getCurrentUserProfileController);
router.patch('/profile', updateCurrentUserProfileController);
router.post('/profile/profile-image', upload.single('file'), uploadCurrentUserProfileImageController);

// Wallet (Bearer USER)
router.get('/wallet', getUserWalletController);
router.get('/refunds', ledger(getRefundHistory, 'Refund history fetched'));
router.get('/cashback', ledger(getCashbackHistory, 'Cashback history fetched'));
router.post('/wallet/topup/order', createWalletTopupOrderController);
router.post('/wallet/topup/verify', verifyWalletTopupPaymentController);

// Referral stats (Bearer USER)
router.get('/referrals/stats', getUserReferralStatsController);
router.get('/referrals/details', getUserReferralDetailsController);
router.post('/referrals/apply', applyUserReferralController);

// Safety / Emergency reports (Bearer USER)
router.post('/safety-emergency-reports', createSafetyEmergencyReportController);
router.get('/safety-emergency-reports', listMySafetyEmergencyReportsController);

// Support tickets (Bearer USER)
router.post('/support/ticket', createSupportTicketController);
router.get('/support/my-tickets', listMySupportTicketsController);

router.get('/cart', getUserCartController);
router.put('/cart', syncUserCartController);
router.post('/cart/validate-restaurants', validateCartRestaurantsController);

// Raw GPS "current location" ping - independent of saved addresses (Bearer USER)
router.post('/location', saveUserCurrentLocationController);

router.get('/addresses', listAddressesController);
router.post('/addresses', addAddressController);
router.patch('/addresses/:addressId', updateAddressController);
router.delete('/addresses/:addressId', deleteAddressController);
router.patch('/addresses/:addressId/default', setDefaultAddressController);

// Restaurants this user has ordered from before, excluding cancelled orders (Bearer USER)
router.get('/ordered-restaurants', getOrderedRestaurantsController);

// Favorites (Bearer USER)
router.get('/favorites', getFavoritesController);
router.post('/favorites/restaurants/:restaurantId', addFavoriteRestaurantController);
router.delete('/favorites/restaurants/:restaurantId', removeFavoriteRestaurantController);
router.post('/favorites/foods/:foodId', addFavoriteFoodController);
router.delete('/favorites/foods/:foodId', removeFavoriteFoodController);

// Group ordering (Bearer USER)
router.post('/group-orders', createGroupOrderController);
router.get('/group-orders/:code', getGroupOrderController);
router.post('/group-orders/:code/join', joinGroupOrderController);
router.put('/group-orders/:code/my-items', setMyGroupItemsController);
router.post('/group-orders/:code/placed', markGroupOrderPlacedController);
router.delete('/group-orders/:code', leaveGroupOrderController);

// Delete account (Bearer USER)
router.delete('/account', deleteUserAccountController);

export default router;
