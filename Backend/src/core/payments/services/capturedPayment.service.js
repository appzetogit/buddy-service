import crypto from 'node:crypto';
import { FoodOrder } from '../../../modules/food/orders/models/order.model.js';
import * as foodTransactionService from '../../../modules/food/orders/services/foodTransaction.service.js';
import { finalizeCheckoutFromWebhook } from '../../../modules/food/orders/services/order.service.js';
import { settleFoodPaymentLink } from '../../../modules/food/orders/services/order-payment.service.js';
import { getRazorpayCredentials, getRazorpayInstance } from '../../../modules/food/orders/helpers/razorpay.helper.js';
import { reconcileCashDepositFromWebhook } from '../../../modules/food/delivery/services/deliveryFinance.service.js';
import { verifyWalletTopupPayment } from '../../../modules/food/user/services/userWallet.service.js';
import { finalizeQuickCheckoutFromWebhook } from '../../../modules/quick-commerce/controllers/order.controller.js';
import { settleRidePaymentFromWebhook } from '../../../modules/taxi/user/controllers/rideController.js';
import {
    TAXI_WALLET_TOPUP_SOURCE,
    verifyAndApplyUserRazorpayWalletTopup,
} from '../../../modules/taxi/user/controllers/userController.js';
import { settleRidePaymentLink } from '../../../modules/taxi/delivery/taxiDelivery.controller.js';
import { OnboardingPaymentLog } from '../../../modules/common/models/onboardingPaymentLog.model.js';
import { verifyPurchase } from '../../membership/membership.service.js';
import { logger } from '../../../utils/logger.js';

/** An order that exists before it is paid. A COD order paid only its advance online, so it is never "paid" here. */
async function markFoodOrderPaid(rzOrderId, rzPaymentId) {
    const order = await FoodOrder.findOneAndUpdate(
        {
            'payment.razorpay.orderId': rzOrderId,
            'payment.method': 'razorpay',
            'payment.status': { $nin: ['paid', 'refunded'] },
        },
        { $set: { 'payment.status': 'paid', 'payment.razorpay.paymentId': rzPaymentId } },
        { new: true },
    );
    if (!order) return false;
    try {
        await foodTransactionService.updateTransactionStatus(order._id, 'captured', {
            status: 'captured',
            razorpayPaymentId: rzPaymentId,
            note: 'Payment status synced via Webhook (payment.captured)',
        });
    } catch (err) {
        logger.error(`Webhook Ledger Error (Order ${order._id}): ${err.message}`);
    }
    return true;
}

/** Paid, but the application was never submitted: the applicant is not asked to pay again. */
async function markOnboardingFeePaid(rzOrderId, rzPaymentId) {
    const log = await OnboardingPaymentLog.findOne({ razorpayOrderId: rzOrderId }).select('_id').lean();
    if (!log) return false;
    await OnboardingPaymentLog.updateOne(
        { _id: log._id, status: { $ne: 'success' } },
        { $set: { status: 'success', razorpayPaymentId: rzPaymentId, errorDetails: null } },
    );
    return true;
}

/**
 * One captured payment -> the thing it paid for, whichever module created it. Normally the app has already
 * verified it and this changes nothing; it matters when the app closed after paying.
 * Every step is idempotent. Throws when Razorpay should deliver the event again.
 */
export async function settleCapturedPayment(payment) {
    const { id: paymentId, order_id: orderId } = payment;
    if (!orderId) return 'ignored (no order)';

    if (await reconcileCashDepositFromWebhook(orderId, paymentId, payment.amount)) return 'rider cash deposit';
    if (await markFoodOrderPaid(orderId, paymentId)) return 'food order';
    if (await finalizeQuickCheckoutFromWebhook(orderId, paymentId)) return 'quick checkout';
    if (await finalizeCheckoutFromWebhook(orderId, paymentId)) return 'food checkout';
    if (await markOnboardingFeePaid(orderId, paymentId)) return 'onboarding fee';

    // The rest is known only from the notes this server stamped on the Razorpay order.
    let order;
    try {
        order = await getRazorpayInstance().orders.fetch(orderId);
    } catch (err) {
        if (err?.statusCode === 400) return 'ignored (order not in this account)';
        throw new Error(`Razorpay order ${orderId} could not be read: ${err?.error?.description || err?.message}`);
    }
    const notes = order?.notes || {};
    const userId = String(notes.userId || '');
    const signature = crypto
        .createHmac('sha256', getRazorpayCredentials().keySecret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
    const proof = { razorpayOrderId: orderId, razorpayPaymentId: paymentId, razorpaySignature: signature };

    if (notes.purpose === 'wallet_topup') {
        await verifyWalletTopupPayment(userId, proof);
        return 'wallet top-up';
    }
    if (notes.purpose === 'membership') {
        await verifyPurchase(userId, proof);
        return 'membership';
    }
    if (notes.source === TAXI_WALLET_TOPUP_SOURCE) {
        await verifyAndApplyUserRazorpayWalletTopup({ orderId, paymentId, signature, userId });
        return 'taxi wallet top-up';
    }
    if (await settleRidePaymentFromWebhook(order, paymentId)) return `taxi ${notes.source}`;

    return 'ignored (not a payment this server settles)';
}

/** A paid payment link: a driver's ride QR or a rider's food collect-QR. */
export async function settlePaidPaymentLink(paymentLink, paymentId) {
    if (await settleRidePaymentLink(paymentLink, paymentId)) return 'taxi ride QR';
    if (await settleFoodPaymentLink(paymentLink.id)) return 'food collect QR';
    return 'ignored (not one of our links)';
}
