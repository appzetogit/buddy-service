import mongoose from 'mongoose';
import { sendWhatsappOrderStatus } from '../../utils/whatsapp.js';
import { logger } from '../../utils/logger.js';
import { config } from '../../config/env.js';

/**
 * Sends the customer a WhatsApp "order_status" message when an order is Placed, Delivered,
 * Cancelled or Refunded - for every flow that uses the schema (food, quick-commerce, taxi).
 *
 * Hooks save() and findOneAndUpdate(), which is how these models change status today.
 * shortcut: updateOne/updateMany/bulkWrite status writes are not seen; move such a write to
 * save()/findOneAndUpdate() (or call notify directly) if one is added.
 *
 * options:
 *   statusPath  - field holding the status ('orderStatus' | 'status')
 *   delivered   - statuses meaning delivered/completed
 *   cancelled   - statuses meaning cancelled
 *   refundPath  - optional field that becomes 'processed' when a refund is done
 *   orderIdOf   - (doc) => text shown as the order number
 *   kindOf      - optional (doc) => 'parcel' | 'ride' | undefined; words the status for that kind
 *                 ("Parcel Booked" instead of "Placed") and uses WHATSAPP_PARCEL_TEMPLATE for parcels
 *   pushRefund  - also send an app push when the refund is processed (for flows with no refund push of their own)
 */
// shortcut: in-process dedupe only; with several server instances a rare duplicate message is possible.
const recent = new Map();

export const whatsappOrderStatusPlugin = (schema, { statusPath, delivered, cancelled, refundPath, orderIdOf, kindOf, pushRefund = false, usageRef }) => {
    const eventFor = (status) =>
        delivered.includes(status) ? 'Delivered' : cancelled.includes(status) ? 'Cancelled' : null;

    const KIND_WORDS = {
        parcel: { Placed: 'Parcel Booked', Delivered: 'Parcel Delivered', Cancelled: 'Parcel Cancelled' },
        ride: { Placed: 'Ride Booked', Delivered: 'Ride Completed', Cancelled: 'Ride Cancelled' },
    };
    const labelFor = (doc, event) => KIND_WORDS[kindOf?.(doc)]?.[event] || event;

    const notify = (doc, event) => {
        // Same event for the same order within 10 min (e.g. webhook + save both fire) goes out once.
        const key = `${doc._id}:${event}`;
        if (recent.has(key)) return;
        recent.set(key, setTimeout(() => recent.delete(key), 600000).unref());
        // A cancelled order gives its free membership use back (no-op when it used none).
        if (event === 'Cancelled' && usageRef) {
            import('../membership/membership.service.js')
                .then(({ revertUsage }) => revertUsage(usageRef(doc), String(doc._id)))
                .catch((error) => logger.error(`[Membership] revert failed: ${error.message}`));
        }
        // A referred customer's first delivered order pays the friend who invited them.
        if (event === 'Delivered' && doc?.userId) {
            import('../../modules/food/user/services/userReferral.service.js')
                .then(({ creditPendingUserReferral }) => creditPendingUserReferral(doc.userId))
                .catch((error) => logger.error(`[Referral] first-order credit failed: ${error.message}`));
        }
        // Status messages (Placed / Delivered / Cancelled / Refunded) are no longer sent on WhatsApp: only
        // the OTP and the "rider is 5 minutes away" message are (see arrivingSoon.service.js).
        // Set WHATSAPP_ORDER_STATUS=on to bring the old messages back.
        if (process.env.WHATSAPP_ORDER_STATUS === 'on') {
            (async () => {
                const User = mongoose.models.FoodUser;
                if (!User || !doc?.userId) return;
                const user = await User.findById(doc.userId).select('name phone').lean();
                if (!user?.phone) return;
                await sendWhatsappOrderStatus({
                    phone: user.phone,
                    name: user.name,
                    orderId: orderIdOf(doc),
                    status: labelFor(doc, event),
                    template: kindOf?.(doc) === 'parcel' ? config.whatsapp.parcelTemplate || undefined : undefined,
                });
            })().catch((error) => logger.error(`[WhatsApp] order status failed: ${error.message}`));
        }
        if (event === 'Refunded' && pushRefund && doc?.userId) {
            const refund = doc.payment?.refund || {};
            const amount = Number(refund.amount || 0);
            const to = (refund.processedMethod || refund.requestedMethod) === 'gateway'
                ? 'your original payment method'
                : 'your Buddy wallet';
            // Imported lazily: the push service imports models, which would loop back here.
            import('./firebase.service.js')
                .then(({ notifyOwnerSafely }) =>
                    notifyOwnerSafely(
                        { ownerType: 'USER', ownerId: String(doc.userId) },
                        {
                            title: 'Refund processed',
                            body: `${amount > 0 ? `Rs ${amount.toFixed(0)}` : 'The amount'} for order #${orderIdOf(doc)} has been refunded to ${to}.`,
                            data: { type: 'order_refunded', orderId: String(orderIdOf(doc)), orderMongoId: String(doc._id) },
                        },
                    ),
                )
                .catch((error) => logger.error(`[Push] refund push failed: ${error.message}`));
        }
    };

    schema.pre('save', function captureChange(next) {
        this.$locals.waChange = {
            isNew: this.isNew,
            status: this.isModified(statusPath),
            refund: refundPath ? this.isModified(refundPath) : false,
        };
        next();
    });

    schema.post('save', (doc) => {
        const change = doc.$locals.waChange;
        if (!change) return;
        if (change.isNew) notify(doc, 'Placed');
        else if (change.status) {
            const event = eventFor(doc.get(statusPath));
            if (event) notify(doc, event);
        }
        if (change.refund && doc.get(refundPath) === 'processed') notify(doc, 'Refunded');
    });

    schema.post('findOneAndUpdate', function afterUpdate(doc) {
        if (!doc) return;
        const set = this.getUpdate()?.$set || {};
        const event = eventFor(set[statusPath]);
        if (event) notify(doc, event);
        // The refund is written either as 'payment.refund.status' or as the whole 'payment.refund' object.
        const refundStatus = refundPath && (set[refundPath] ?? set[refundPath.replace(/\.[^.]+$/, '')]?.status);
        if (refundStatus === 'processed') notify(doc, 'Refunded');
    });
};
