import { orderDedupe } from '../../../../middleware/orderDedupe.js';
import express from 'express';
import {
    calculateOrderController,
    createOrderController,
    verifyPaymentController,
    cancelCheckoutController,
    listOrdersUserController,
    getOrderPaymentsUserController,
    getOrderByIdUserController,
    getOrderInvoiceUserController,
    cancelOrderController,
    submitOrderRatingsController,
    getOrderDropOtpUserController,
    getOrderRouteUserController,
    updateOrderInstructionsController,
    validateRestaurantChainController,
    restaurantEligibilityController,
    riderAvailabilityController,
} from '../controllers/order.controller.js';

import { refuseIfComingSoon } from '../../../common/serviceLaunch/serviceLaunch.service.js';

const router = express.Router();

router.post('/validate-restaurant-chain', validateRestaurantChainController);
router.post('/calculate', calculateOrderController);
router.post('/', refuseIfComingSoon('food'), orderDedupe(5), createOrderController);
router.post('/verify-payment', verifyPaymentController);
router.post('/checkout/:checkoutId/cancel', cancelCheckoutController);
router.get('/', listOrdersUserController);
router.get('/restaurant-eligibility', restaurantEligibilityController);
router.get('/rider-availability', riderAvailabilityController);
router.get('/:orderId/payments', getOrderPaymentsUserController);
router.get('/:orderId/drop-otp', getOrderDropOtpUserController);
router.get('/:orderId/route', getOrderRouteUserController);
router.get('/:orderId/invoice', getOrderInvoiceUserController);
router.get('/:orderId', getOrderByIdUserController);
router.patch('/:orderId/cancel', cancelOrderController);
router.patch('/:orderId/ratings', submitOrderRatingsController);
router.patch('/:orderId/instructions', updateOrderInstructionsController);

export default router;
