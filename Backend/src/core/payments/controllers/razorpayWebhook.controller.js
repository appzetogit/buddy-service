import crypto from 'crypto';
import { FoodOrder } from '../../../modules/food/orders/models/order.model.js';
import { settleCapturedPayment, settlePaidPaymentLink } from '../services/capturedPayment.service.js';
import { config } from '../../../config/env.js';
import { logger } from '../../../utils/logger.js';

/**
 * ✅ NEW: Centralized Razorpay Webhook Handler (Core Layer)
 * Manages atomic updates for order payments and refunds across all modules.
 */
export const handleRazorpayWebhook = async (req, res) => {
    const signature = req.headers['x-razorpay-signature'];
    const secret = config.razorpayWebhookSecret;

    // 1. Verify Signature using raw body buffer
    if (!secret) {
        // Spell this out: an unset secret rejects EVERY webhook, so payment.captured and
        // refund events are silently never processed. That looks identical to "Razorpay isn't
        // calling us" unless the cause is named.
        logger.error(
            'Razorpay Webhook REJECTED: RAZORPAY_WEBHOOK_SECRET is not set. ' +
            'All payment/refund webhooks will fail until it matches the dashboard webhook secret.',
        );
        return res.status(400).send('Webhook secret not configured');
    }
    if (!signature || !req.rawBody) {
        logger.warn('Razorpay Webhook: Missing x-razorpay-signature header or raw body.');
        return res.status(400).send('Invalid signature');
    }

    const expected = crypto
        .createHmac('sha256', secret)
        .update(req.rawBody)
        .digest('hex');

    // Constant-time compare — a plain !== leaks the expected digest byte-by-byte via timing.
    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(String(signature), 'utf8');
    const signatureValid =
        expectedBuf.length === providedBuf.length &&
        crypto.timingSafeEqual(expectedBuf, providedBuf);

    if (!signatureValid) {
        logger.warn('Razorpay Webhook: Signature verification failed.');
        return res.status(400).send('Invalid signature');
    }

    const { event, payload } = req.body;
    logger.info(`Razorpay Webhook Received: ${event}`);

    try {
        // --- 🟢 Handle Payment Captured (Success) ---
        if (event === 'payment.captured') {
            const paymentObj = payload.payment.entity;
            const settledAs = await settleCapturedPayment(paymentObj);
            logger.info(`Webhook [payment.captured]: ${paymentObj.id} -> ${settledAs}`);
        }

        // --- 🟢 A rider's / driver's collect-QR link was paid ---
        if (event === 'payment_link.paid') {
            const settledAs = await settlePaidPaymentLink(payload.payment_link.entity, payload.payment?.entity?.id);
            logger.info(`Webhook [payment_link.paid]: ${payload.payment_link.entity.id} -> ${settledAs}`);
        }

        // --- 🔴 Handle Payment Failed ---
        //
        // Previously unhandled: only the browser's onError/onDismiss callback cancelled the
        // checkout, so a customer whose payment failed after they closed the tab (or lost
        // connectivity) left the session stuck in 'pending_payment' until its 30-minute TTL,
        // and a placed order kept payment.status 'pending' with nothing to correct it.
        if (event === 'payment.failed') {
            const paymentObj = payload?.payment?.entity || {};
            const rzOrderId = paymentObj.order_id;
            const rzPaymentId = paymentObj.id;
            const reason = paymentObj.error_description || paymentObj.error_reason || 'Payment failed';

            if (rzOrderId) {
                // Pay-then-place: only note the reason. The customer can retry the same Razorpay order in the
                // same window, so the session must stay payable; an abandoned one just expires.
                // (Food and Quick Commerce sessions share one collection.)
                const { FoodCheckoutSession } = await import(
                    '../../../modules/food/orders/models/foodCheckoutSession.model.js'
                );
                await FoodCheckoutSession.updateOne(
                    { 'razorpay.orderId': rzOrderId, status: 'pending_payment' },
                    { $set: { failureReason: String(reason).slice(0, 300) } },
                );

                // Place-then-pay: an order already exists and its payment did not go through.
                try {
                    const failedOrder = await FoodOrder.findOneAndUpdate(
                        {
                            'payment.razorpay.orderId': rzOrderId,
                            'payment.method': 'razorpay',
                            'payment.status': { $nin: ['paid', 'refunded'] },
                        },
                        {
                            $set: {
                                'payment.status': 'failed',
                                'payment.failureReason': String(reason).slice(0, 300),
                                ...(rzPaymentId ? { 'payment.razorpay.paymentId': rzPaymentId } : {}),
                            },
                        },
                        { new: true },
                    );
                    if (failedOrder) {
                        logger.warn(
                            `Webhook [payment.failed]: Order ${failedOrder.order_id || failedOrder._id} payment failed — ${reason}`,
                        );
                    }
                } catch (orderErr) {
                    logger.error(`Webhook payment.failed order update error: ${orderErr.message}`);
                }
            }
        }

        // --- 🔴 Handle Refund Processed ---
        if (event === 'refund.processed') {
            const refundObj = payload.refund.entity;
            const rzPaymentId = refundObj.payment_id;
            const rzRefundId = refundObj.id;
            const refundAmount = refundObj.amount / 100; // to major unit

            // Sync refund fields in the order
            const order = await FoodOrder.findOneAndUpdate(
                { 
                    "payment.razorpay.paymentId": rzPaymentId,
                    "payment.refund.status": { $ne: 'processed' }
                },
                { 
                    $set: { 
                        "payment.status": 'refunded',
                        "payment.refund": {
                            status: 'processed',
                            amount: refundAmount,
                            refundId: rzRefundId,
                            processedAt: new Date()
                        }
                    } 
                },
                { new: true }
            );

            if (order) {
                logger.info(`Webhook [refund.processed]: Synced Order ${order.orderId} (Refunded)`);
            } else {
                // ✅ ADDED: Log warn if order not found for refund
                logger.warn(`Webhook [refund.processed]: Order not found or already refunded for RZ-Payment: ${rzPaymentId}`);
            }
        }

        res.status(200).json({ status: 'ok' });
    } catch (err) {
        // 500 makes Razorpay deliver the event again; every step above is safe to repeat.
        logger.error(`Razorpay Webhook Logic Error: ${err.message}`);
        res.status(500).json({ message: 'Internal Server Error' });
    }
};
