import express from 'express';
import {
    getPaymentHistoryController,
    getOrderTransactionsController,
    getUserWalletBalanceController,
    getUserWalletTransactionsController,
    getRestaurantWalletController,
    getDeliveryWalletController,
    getAdminWalletController,
    getAdminFinanceSummaryController,
    listSettlementsController,
    createSettlementController,
    processSettlementController,
    listRefundsController,
    getRefundsByOrderController
} from './payment.controller.js';

import { requireRoles } from '../roles/role.middleware.js';
import { adminAccessGuard } from '../admin/adminAccess.middleware.js';

const router = express.Router();
const adminOnly = [requireRoles('ADMIN'), adminAccessGuard];

// ─── Payment history for an order (user sees their payment trail) ───
router.get('/orders/:orderId/payments', requireRoles('USER', 'ADMIN'), getPaymentHistoryController);
router.get('/orders/:orderId/transactions', requireRoles('USER', 'ADMIN'), getOrderTransactionsController);
router.get('/orders/:orderId/refunds', requireRoles('USER', 'ADMIN'), getRefundsByOrderController);

// ─── User wallet (new transaction-based endpoints) ───
router.get('/wallet/balance', getUserWalletBalanceController);
router.get('/wallet/transactions', getUserWalletTransactionsController);

// ─── Restaurant wallet ───
router.get('/restaurant/:restaurantId/wallet', requireRoles('RESTAURANT', 'ADMIN'), getRestaurantWalletController);

// ─── Delivery partner wallet ───
router.get('/delivery/:deliveryPartnerId/wallet', requireRoles('DELIVERY_PARTNER', 'DRIVER', 'ADMIN'), getDeliveryWalletController);

// ─── Admin / Finance ───
router.get('/admin/wallet', ...adminOnly, getAdminWalletController);
router.get('/admin/finance/summary', ...adminOnly, getAdminFinanceSummaryController);
router.get('/admin/settlements', ...adminOnly, listSettlementsController);
router.post('/admin/settlements', ...adminOnly, createSettlementController);
router.post('/admin/settlements/:id/process', ...adminOnly, processSettlementController);
router.get('/admin/refunds', ...adminOnly, listRefundsController);

export default router;
