/**
 * Quick Commerce order document (collection: quick_orders).
 *
 * Separate from food_orders on purpose: Food queries do not filter by orderType, so a QC
 * order living there would surface in Food admin/restaurant/user lists.
 */
import mongoose from 'mongoose';
import { whatsappOrderStatusPlugin } from '../../../core/notifications/whatsappOrderStatus.plugin.js';
import { zoneScopePlugin, byQuickOrders } from '../../../core/admin/zoneScope.js';

const geoPointSchema = new mongoose.Schema(
    {
        type: { type: String, enum: ['Point'], default: undefined },
        coordinates: { type: [Number], default: undefined }
    },
    { _id: false }
);

const orderItemSchema = new mongoose.Schema(
    {
        itemId: { type: String, required: true, trim: true },
        name: { type: String, required: true, trim: true },
        type: { type: String, enum: ['food', 'quick'], required: true },
        sourceId: { type: String, required: true, trim: true },
        sourceName: { type: String, default: '', trim: true },
        price: { type: Number, required: true, min: 0 },
        quantity: { type: Number, required: true, min: 1 },
        isVeg: { type: Boolean, default: true },
        image: { type: String, default: '' },
        variantName: { type: String, default: '', trim: true },
        notes: { type: String, default: '' },
        /** QC-only: header category id at order time. Food items leave this empty. */
        headerId: { type: String, default: '', trim: true },
        /** QC-only: GST % this line was billed with (0 when the seller has no GST number). Absent on older orders. */
        gstRate: { type: Number, min: 0 },
        /** QC-only return-policy snapshot. Absent on historical / Food items. */
        returnsEnabled: { type: Boolean },
        returnWindowHours: { type: Number, min: 1 },
    },
    { _id: false }
);

const pickupPointSchema = new mongoose.Schema(
    {
        pickupType: { type: String, enum: ['food', 'quick'], required: true },
        sourceId: { type: String, required: true, trim: true },
        sourceName: { type: String, default: '', trim: true },
        address: { type: String, default: '', trim: true },
        phone: { type: String, default: '', trim: true },
        location: {
            type: geoPointSchema,
            default: undefined
        },
        itemIds: { type: [String], default: [] }
    },
    { _id: false }
);

const dispatchLegSchema = new mongoose.Schema(
    {
        legId: { type: String, required: true, trim: true },
        pickupType: { type: String, enum: ['food', 'quick'], required: true },
        sourceId: { type: String, required: true, trim: true },
        sourceName: { type: String, default: '', trim: true },
        deliveryFee: { type: Number, default: 0, min: 0 },
        riderEarning: { type: Number, default: 0, min: 0 },
        deliveryPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', default: null },
        assignedAt: { type: Date, default: null },
        partnerCandidates: [{
            partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner' },
            distanceKm: { type: Number, min: 0, default: null }
        }]
    },
    { _id: false }
);

const dispatchPlanSchema = new mongoose.Schema(
    {
        strategy: {
            type: String,
            enum: ['single', 'split', 'express_split'],
            default: 'single'
        },
        combinedPickupEligible: { type: Boolean, default: false },
        pickupDistanceKm: { type: Number, default: null },
        sameDirection: { type: Boolean, default: false },
        reason: { type: String, default: '', trim: true },
        legs: { type: [dispatchLegSchema], default: [] }
    },
    { _id: false }
);

const deliveryAddressSchema = new mongoose.Schema(
    {
        label: { type: String, enum: ['Home', 'Office', 'Other', 'Current Location'], default: 'Home' },
        street: { type: String, required: true, trim: true },
        additionalDetails: { type: String, default: '', trim: true },
        city: { type: String, required: true, trim: true },
        state: { type: String, required: true, trim: true },
        zipCode: { type: String, default: '', trim: true },
        phone: { type: String, default: '', trim: true },
        /** Copied from the saved address so the rider sees the gate/building photo. */
        photoUrl: { type: String, default: '', trim: true },
        location: {
            type: geoPointSchema,
            default: undefined
        }
    },
    { _id: false }
);

const pricingSchema = new mongoose.Schema(
    {
        subtotal: { type: Number, required: true, min: 0 },
        tax: { type: Number, default: 0, min: 0 },
        /** `tax` is all the GST the customer pays; these split it into product GST and GST on the platform charges. */
        itemGst: { type: Number, default: 0, min: 0 },
        feeGst: { type: Number, default: 0, min: 0 },
        deliveryGst: { type: Number, default: 0, min: 0 },
        platformFeeGst: { type: Number, default: 0, min: 0 },
        packagingGst: { type: Number, default: 0, min: 0 },
        handlingGst: { type: Number, default: 0, min: 0 },
        /** [{ sellerId, gstApplied, itemGst, packagingGst }]: each seller's own part of itemGst and packagingGst. */
        sellerGst: { type: mongoose.Schema.Types.Mixed },
        packagingFee: { type: Number, default: 0, min: 0 },
        /** Packaging the customer did not pay because of a membership (seller still gets packagingFee). */
        packagingWaived: { type: Number, default: 0, min: 0 },
        membership: { type: mongoose.Schema.Types.Mixed },
        deliveryFee: { type: Number, default: 0, min: 0 },
        totalDeliveryFee: { type: Number, default: 0, min: 0 },
        userDeliveryFee: { type: Number, default: 0, min: 0 },
        restaurantDeliveryFee: { type: Number, default: 0, min: 0 },
        sponsoredDelivery: { type: Boolean, default: false },
        sponsoredKm: { type: Number, default: 0, min: 0 },
        deliveryDistanceKm: { type: Number, default: null, min: 0 },
        distanceEstimated: { type: Boolean, default: false },
        deliverySponsorType: { type: String, default: 'USER_FULL', trim: true },
        platformFee: { type: Number, default: 0, min: 0 },
        handlingFee: { type: Number, default: 0, min: 0 },
        discount: { type: Number, default: 0, min: 0 },
        couponCode: { type: String, default: null, trim: true },
        appliedCoupon: {
            code: { type: String, default: null, trim: true },
            discount: { type: Number, default: 0, min: 0 },
            source: { type: String, enum: ['admin', 'restaurant'], default: null }
        },
        couponUsageConsumed: { type: Boolean, default: false },
        referralDiscount: { type: Number, default: 0, min: 0 },
        restaurantCommissionPercentage: { type: Number, default: 0, min: 0 },
        restaurantCommission: { type: Number, default: 0, min: 0 },
        /** Food Quick surcharge (Phase 2.2). 0 for Basic. Never merge into deliveryFee. */
        quickDeliveryFee: { type: Number, default: 0, min: 0 },
        quickPlatformShare: { type: Number, default: 0, min: 0 },
        quickRiderBonus: { type: Number, default: 0, min: 0 },
        /** Alias of quickRiderBonus — policy name for Rider Quick Share. */
        quickRiderShare: { type: Number, default: 0, min: 0 },
        quickRestaurantShare: { type: Number, default: 0, min: 0 },
        quickSharePcts: {
            platform: { type: Number, default: 0, min: 0 },
            rider: { type: Number, default: 0, min: 0 },
            restaurant: { type: Number, default: 0, min: 0 },
        },
        quickFinanceVersion: { type: String, default: '' },
        total: { type: Number, required: true, min: 0 },
        currency: { type: String, default: 'INR' },
        /** How the delivery fee and the rider payout were built (speed option, split / multi-store surcharges). */
        deliveryFeeBreakdown: { type: mongoose.Schema.Types.Mixed, default: undefined }
    },
    { _id: false }
);

const paymentSchema = new mongoose.Schema(
    {
        method: {
            type: String,
            enum: ['cash', 'razorpay', 'razorpay_qr', 'wallet'],
            required: true
        },
        status: {
            type: String,
            enum: [
                'cod_pending',
                'created',
                'authorized',
                'paid',
                'failed',
                'refunded',
                'pending_qr',
                'cancelled'
            ],
            default: 'cod_pending'
        },
        amountDue: { type: Number, min: 0 },
        /** Online orders paid partly from the user's wallet: wallet part + gateway part = amountDue. */
        walletAmount: { type: Number, default: 0, min: 0 },
        onlineAmount: { type: Number, default: 0, min: 0 },
        razorpay: {
            orderId: { type: String },
            paymentId: { type: String },
            signature: { type: String }
        },
        qr: {
            qrId: { type: String },
            imageUrl: { type: String },
            paymentLinkId: { type: String },
            shortUrl: { type: String },
            status: { type: String },
            expiresAt: { type: Date }
        },
        // ✅ NEW: Added refund object to track refund status without breaking existing flow
        refund: {
            status: { 
                type: String, 
                enum: ['none', 'pending', 'processed', 'failed'], 
                default: 'none' 
            },
            amount: { type: Number, default: 0 },
            refundId: { type: String, default: '' },
            requestedMethod: {
                type: String,
                enum: ['wallet', 'gateway'],
                default: undefined
            },
            processedMethod: {
                type: String,
                enum: ['wallet', 'gateway'],
                default: undefined
            },
            requestedAt: { type: Date, default: null },
            requestedByUser: { type: Boolean, default: false },
            reason: { type: String, default: '' },
            processedAt: { type: Date }
        },
        /** Cash on delivery with an advance (see modules/common/cod/cod.service.js). */
        cod: {
            enabled: { type: Boolean, default: false },
            percent: { type: Number, default: 0 },
            advanceAmount: { type: Number, default: 0 },
            advanceWalletAmount: { type: Number, default: 0 },
            advanceOnlineAmount: { type: Number, default: 0 },
            remainingAmount: { type: Number, default: 0 },
            advanceStatus: { type: String, enum: ['none', 'paid', 'refunded'], default: 'none' },
            refundedAmount: { type: Number, default: 0 },
            refundedAt: { type: Date, default: null },
            collectedAmount: { type: Number, default: 0 },
            collectedAt: { type: Date, default: null }
        }
    },
    { _id: false }
);

const dispatchSchema = new mongoose.Schema(
    {
        modeAtCreation: { type: String, enum: ['auto', 'manual'], default: 'manual' },
        status: {
            type: String,
            // 'offered' = waiting on rider replies; no rider is bound to the order yet.
            enum: ['unassigned', 'offered', 'assigned', 'accepted', 'rejected', 'cancelled'],
            default: 'unassigned'
        },
        deliveryPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', default: null },
        assignedAt: { type: Date },
        acceptedAt: { type: Date },
        /** List of partners who were offered this order (to avoid repeats and track timeouts) */
        offeredTo: [{
            partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner' },
            at: { type: Date, default: Date.now },
            action: { type: String, enum: ['offered', 'rejected', 'timeout'], default: 'offered' },
            attemptNumber: { type: Number, default: null },
            radiusKm: { type: Number, default: null }
        }],
        /** Seconds the DP offer modal should count down (Food Quick uses shorter window). */
        offerTimeoutSec: { type: Number, default: null, min: 10, max: 180 },
        /** Number of rider hunts run so far; drives the radius/phase ladder and the no-rider cancel. */
        dispatchAttempt: { type: Number, default: 0, min: 0 },
        /** Set once the admin "no rider for a long time" alert has fired. */
        crisisAlertedAt: { type: Date, default: null },
        /** Scheduled order nobody booked a gig for (or no gig rider could take): waits for the admin to pick a rider. */
        /** Customer chose to wait because every rider was busy: hunts for the (longer) queue time instead of the normal one. */
        queuedForDriver: { type: Boolean, default: false },
        needsAdminAssign: { type: Boolean, default: false },
        needsAdminAssignReason: { type: String, default: '' },
        needsAdminAssignAt: { type: Date, default: null },
        /** Rider the admin picked before the order activated; assigned the moment it goes live. */
        preassignedPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', default: null },
        /** The current rider was chosen by the admin (not hunted): gig rules do not block them. */
        assignedByAdmin: { type: Boolean, default: false },
        /** Throttle for the "store has not accepted yet" reminder. */
        sellerAckResendAt: { type: Date, default: null },
        sellerAckAlertedAt: { type: Date, default: null },
        /** Second-rider (shared order) state, same meaning as Food. */
        isShared: { type: Boolean, default: false },
        sharedPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', default: null },
        shareOpenedAt: { type: Date, default: null },
        /** Admin assign / reassign audit trail. */
        assignmentHistory: [{
            at: { type: Date, default: Date.now },
            action: { type: String, enum: ['assigned', 'reassigned', 'second_assigned'] },
            fromPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', default: null },
            toPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', default: null },
            byRole: { type: String, default: 'ADMIN' },
            byId: { type: mongoose.Schema.Types.ObjectId, default: null },
            note: { type: String, default: '' }
        }],
    },
    { _id: false }
);

const deliveryStateSchema = new mongoose.Schema(
    {
        currentPhase: {
            type: String,
            enum: [
                'waiting_activation',
                'en_route_to_pickup',
                'at_pickup',
                'en_route_to_delivery',
                'at_drop',
                'delivered',
                'completed',
                'cancelled'
            ],
            // Instant orders start idle; en_route_to_pickup is set only after rider accept.
            default: 'waiting_activation'
        },
        status: { type: String, default: '' },
        reachedPickupAt: { type: Date, default: null },
        reachedDropAt: { type: Date, default: null },
        pickedUpAt: { type: Date, default: null },
        deliveredAt: { type: Date, default: null },
        billImageUrl: { type: String, default: '' },
        /** Primary rider confirmed the earnings split with the second rider. */
        isSplitConfirmed: { type: Boolean, default: false }
    },
    { _id: false }
);

const statusHistorySchema = new mongoose.Schema(
    {
        at: { type: Date, default: Date.now },
        byRole: { type: String, enum: ['USER', 'RESTAURANT', 'SELLER', 'DELIVERY_PARTNER', 'ADMIN', 'SYSTEM'] },
        byId: { type: mongoose.Schema.Types.ObjectId },
        from: { type: String },
        to: { type: String },
        note: { type: String, default: '' }
    },
    { _id: false }
);

const orderEntityRatingSchema = new mongoose.Schema(
    {
        rating: { type: Number, min: 1, max: 5 },
        comment: { type: String, default: '', trim: true },
        ratedAt: { type: Date, default: Date.now }
    },
    { _id: false }
);

const orderRatingsSchema = new mongoose.Schema(
    {
        restaurant: { type: orderEntityRatingSchema, default: undefined },
        deliveryPartner: { type: orderEntityRatingSchema, default: undefined },
        /** What the customer rated, item by item (restaurant / seller scores come from these). */
        items: {
            type: [new mongoose.Schema(
                {
                    itemId: { type: String, required: true },
                    itemType: { type: String, enum: ['food', 'quick'], default: 'food' },
                    name: { type: String, default: '' },
                    rating: { type: Number, min: 1, max: 5, required: true },
                    comment: { type: String, default: '', trim: true },
                    ratedAt: { type: Date, default: Date.now }
                },
                { _id: false }
            )],
            default: undefined
        }
    },
    { _id: false }
);

const deliveryVerificationSchema = new mongoose.Schema(
    {
        dropOtp: {
            required: { type: Boolean, default: false },
            verified: { type: Boolean, default: false }
        },
        /** Rider's photo of the delivered parcel, taken before the customer OTP is checked. */
        dropProof: {
            imageUrl: { type: String, default: '' },
            uploadedAt: { type: Date, default: null },
            partnerId: { type: mongoose.Schema.Types.ObjectId, default: null }
        }
    },
    { _id: false }
);

/**
 * Live state of each store stop on a multi-store order (same shape as Food's pickup rows so the
 * rider app's multi-stop screens work unchanged). `restaurantId` holds the seller id.
 */
const pickupStopSchema = new mongoose.Schema(
    {
        restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true },
        restaurantName: { type: String, default: '' },
        address: { type: String, default: '' },
        phone: { type: String, default: '' },
        status: {
            type: String,
            enum: ['pending', 'accepted', 'preparing', 'ready', 'picked_up', 'cancelled'],
            default: 'pending'
        },
        location: { type: geoPointSchema, default: undefined },
        items: [String],
        /** Visit order (0-based). The stop nearest the customer is last. */
        sequence: { type: Number, default: 0 },
        prepMinutes: { type: Number, default: 0, min: 0 },
        /** Extra minutes this store asked for while preparing (shifts the customer's promised time). */
        prepExtraMinutes: { type: Number, default: 0, min: 0 },
        readyAt: { type: Date, default: null },
        permanentlyDropped: { type: Boolean, default: false },
        pickedAt: { type: Date, default: null },
        droppedAt: { type: Date, default: null },
        billImageUrl: { type: String, default: null },
        /** Seller-side handover OTP for this pickup stop — mirrors Food's pickupOtp. */
        pickupOtp: { type: String, default: '' },
        pickupOtpVerified: { type: Boolean, default: false },
    },
    { _id: false }
);

/**
 * One rider's share of a two-rider (shared) order - same shape as Food's delivery leg so the rider
 * app, which already understands legs, works unchanged. Each leg has its own handover OTP.
 */
const deliveryLegSchema = new mongoose.Schema(
    {
        legIndex: { type: Number, required: true },
        role: { type: String, enum: ['primary', 'secondary'], required: true },
        partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', default: null },
        status: {
            type: String,
            enum: ['assigned', 'en_route_to_pickup', 'at_pickup', 'picked_up', 'at_drop', 'delivered', 'cancelled'],
            default: 'assigned'
        },
        /** Stop-level split (several stores): the stores this leg collects from. */
        restaurantIds: [{ type: mongoose.Schema.Types.ObjectId }],
        /** Item-level split (one store): which order.items lines, and how many units, this leg carries. */
        itemSplits: [
            {
                itemIndex: { type: Number, required: true },
                quantity: { type: Number, required: true, min: 1 },
                _id: false,
            },
        ],
        otp: { type: String, default: '' },
        otpVerified: { type: Boolean, default: false },
        /** Delivery photo for this rider's drop (taken before this leg's OTP is checked). */
        dropProofUrl: { type: String, default: '' },
        dropProofAt: { type: Date, default: null },
        earning: { type: Number, default: 0, min: 0 },
        assignedAt: { type: Date, default: Date.now },
        reachedPickupAt: { type: Date, default: null },
        pickedAt: { type: Date, default: null },
        reachedDropAt: { type: Date, default: null },
        deliveredAt: { type: Date, default: null },
    },
    { _id: false }
);

const orderSchema = new mongoose.Schema(
    {
        orderType: {
            type: String,
            enum: ['food', 'quick','mixed'],
            default: 'food',
            index: true
        },
        orderId: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },
        sessionId: {
            type: String,
            default: '',
            trim: true,
            index: true
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodUser',
            default: null
        },
        restaurantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodRestaurant',
            required() {
                return this.orderType === 'food';
            },
            default: null
        },
        zoneId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodZone',
            index: true
        },
        transactionId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodTransaction',
            index: true
        },
        items: {
            type: [orderItemSchema],
            required: true,
            validate: (v) => Array.isArray(v) && v.length > 0
        },
        pickupPoints: {
            type: [pickupPointSchema],
            default: []
        },
        /** Per-store stop state; only filled for multi-store orders. */
        pickups: { type: [pickupStopSchema], default: [] },
        deliveryAddress: {
            type: deliveryAddressSchema,
            required() {
                return this.orderType === 'food' || this.orderType === 'quick' || this.orderType === 'mixed';
            }
        },
        pricing: {
            type: pricingSchema,
            required: true
        },
        /**
         * Food Instant delivery mode (Phase 2.2).
         * "quick" = Food Quick Delivery surcharge path.
         * Default "basic" preserves historical Instant behavior.
         * Never confuse with orderType:"quick" (Quick Commerce).
         */
        deliveryMode: {
            type: String,
            enum: ['basic', 'quick'],
            default: 'basic',
            index: true,
        },
        /**
         * Food Quick promised ETA window + forensic snapshot.
         * Absent on Basic. SLA clock = 'placed' (startsAt at create).
         */
        etaPromise: {
            min: { type: Number, default: null },
            max: { type: Number, default: null },
            mid: { type: Number, default: null },
            startsAt: { type: Date, default: null },
            endsAt: { type: Date, default: null },
            /** BC alias for kitchenPrepMinutes (v1 field name). */
            prepMinutes: { type: Number, default: null },
            kitchenPrepMinutes: { type: Number, default: null },
            assignmentMinutes: { type: Number, default: null },
            pickupMinutes: { type: Number, default: null },
            travelMinutes: { type: Number, default: null },
            bufferMinutes: { type: Number, default: null },
            engineVersion: { type: String, default: '' },
            /** Frozen: 'placed' — promise starts at order placement. */
            slaClock: { type: String, default: 'placed' },
            prepSource: { type: String, default: '' },
            travelSource: { type: String, default: '' },
            assignmentSource: { type: String, default: '' },
            rejectionReason: { type: String, default: '' },
            components: {
                kitchenPrepMinutes: { type: Number, default: null },
                assignmentMinutes: { type: Number, default: null },
                pickupMinutes: { type: Number, default: null },
                travelMinutes: { type: Number, default: null },
                bufferMinutes: { type: Number, default: null },
            },
            sources: {
                prepSource: { type: String, default: '' },
                assignmentSource: { type: String, default: '' },
                pickupSource: { type: String, default: '' },
                travelSource: { type: String, default: '' },
                bufferSource: { type: String, default: '' },
            },
        },
        /** Food Quick SLA outcome + compensation audit. Clock = etaPromise.slaClock. */
        sla: {
            breached: { type: Boolean, default: false },
            delayMinutes: { type: Number, default: 0, min: 0 },
            compensationAmount: { type: Number, default: 0, min: 0 },
            compensationMode: { type: String, enum: ['wallet', 'refund'], default: undefined },
            compensationStatus: { type: String, default: '' },
            compensatedAt: { type: Date, default: null },
            /** Mirror of ETA SLA clock for reports ('placed'). */
            slaClock: { type: String, default: 'placed' },
        },
        /**
         * Denormalized payment snapshot for fast reads & legacy clients.
         * Authoritative audit trail: collection `food_order_payments` (FoodOrderPayment model).
         */
        payment: {
            type: paymentSchema,
            required: true
        },
        // Removed from the admin order lists only; see core/admin/hideOrder.js.
        adminDeletedAt: { type: Date, default: null },
        /** Set once when the "late order" alert has been sent (core/lateOrderAlerts.service.js). */
        lateAlertedAt: { type: Date, default: null },
        adminDeletedBy: { type: String },
        orderStatus: {
            type: String,
            enum: [
                'placed',
                'created',
                'scheduled',
                'confirmed',
                'preparing',
                'ready_for_pickup',
                'picked_up',
                'delivered',
                'cancelled_by_user',
                'cancelled_by_restaurant',
                'cancelled_by_admin',
                'cancelled_by_system'
            ],
            default: 'created'
        },
        /** Latest QC return lifecycle status (denormalized from SellerReturn). */
        returnStatus: {
            type: String,
            default: '',
            trim: true,
            index: true,
        },
        dispatch: {
            type: dispatchSchema,
            default: () => ({})
        },
        dispatchPlan: {
            type: dispatchPlanSchema,
            default: () => ({})
        },
        deliveryState: {
            type: deliveryStateSchema,
            default: () => ({})
        },
        statusHistory: {
            type: [statusHistorySchema],
            default: []
        },
        ratings: {
            type: orderRatingsSchema,
            default: () => ({})
        },
        /** Customer's note for the seller (not the rider — see deliveryInstructions for that). */
        note: { type: String, default: '', trim: true, maxlength: 200 },
        restaurantNote: { type: String, default: '', trim: true },
        /** Every seller KOT print, per seller: a later print is labelled REPRINT. */
        kotPrints: { type: [{ _id: false, sellerId: mongoose.Schema.Types.ObjectId, at: Date }], default: undefined },
        /** Mirrors Food's `deliveryInstructions` — kept separate from `note` to match Food's split. */
        deliveryInstructions: { type: String, default: '', trim: true, maxlength: 240 },
        /** Customer tip at checkout; credited on top of riderEarning when delivery completes (see quickRiderFlow.service.js). */
        tipAmount: { type: Number, default: 0, min: 0 },
        /** Actor who cancelled: user | restaurant | admin | system */
        cancelledBy: { type: String, default: null, trim: true },
        /** Human-readable cancel reason (e.g. timeout "Restaurant not accept"). */
        cancellationReason: { type: String, default: '', trim: true },
        /** Set once when inventory is restored after cancel — prevents double restore. */
        stockRestoredAt: { type: Date, default: null },
        sendCutlery: { type: Boolean, default: true },
        deliveryFleet: { type: String, default: 'standard', trim: true },
        scheduledAt: { type: Date, default: null },
        /** Shop picture by seller id, saved when a rider is called, so every rider card can show it. */
        storeImages: { type: mongoose.Schema.Types.Mixed, default: undefined },
        /** Placed while a store had paused itself (inside its hours): parked as `scheduled` with no slot
         * and activated as soon as every store in [awaitingShopSellerIds] takes orders again. */
        awaitingShopOnline: { type: Boolean, default: false },
        awaitingShopSellerIds: { type: [String], default: [] },
        /** Delivery speed picked at checkout (admin-defined options). */
        deliveryOption: { type: String, default: '', trim: true },
        deliverySpeedOptionId: { type: String, default: '', trim: true },
        deliveryTime: { type: String, default: '', trim: true },
        estimatedTime: { type: Number, default: null, min: 1 },
        /** Largest extra prep time any store added (see prepExtend.helpers). */
        prepExtraMinutes: { type: Number, default: 0, min: 0 },
        /** True once a second rider joined and the order runs as two independent legs. */
        /** Money returned for a store that dropped out of a multi-store order. */
        partialRefunds: [
            {
                amount: { type: Number, min: 0 },
                reason: { type: String, default: '' },
                sellerId: { type: String, default: '' },
                method: { type: String, default: '' },
                refundId: { type: String, default: '' },
                at: { type: Date, default: Date.now },
                _id: false,
            },
        ],
        isDualLeg: { type: Boolean, default: false },
        splitMode: { type: String, enum: ['none', 'stop', 'item'], default: 'none' },
        legs: { type: [deliveryLegSchema], default: [] },
        isSplitOrder: { type: Boolean, default: false },
        isMultiSeller: { type: Boolean, default: false },
        /** When scheduled → placed (restaurant activation). Additive; missing on legacy docs. */
        activatedAt: { type: Date, default: null },
        /** BullMQ job id for NOTIFY_SCHEDULED_ORDER (cancel / dedupe). */
        scheduleNotifyJobId: { type: String, default: null, trim: true },
        riderEarning: { type: Number, default: 0, min: 0 },
        /** Second rider's share when the order is shared (riderEarning then holds the primary's share). */
        sharedRiderEarning: { type: Number, default: 0, min: 0 },
        /** Last delay reported by the rider or the store; shown to the customer. */
        delayContext: {
            reason: { type: String, default: '', trim: true },
            reportedBy: { type: String, default: '' },
            reportedAt: { type: Date, default: null }
        },
        // QC admin coupons may push platform profit negative until later fees recover.
        platformProfit: { type: Number, default: 0 },
        /** After delivery/capture, money snapshot must not be rewritten — use refund/ledger paths. */
        financialsLocked: { type: Boolean, default: false, index: true },
        financialsLockedAt: { type: Date, default: null },
        /** Plain 4-digit OTP for handover; cleared after successful verify (never expose to partner in API responses). */
        deliveryOtp: { type: String, default: '', select: false },
        /** Copy of the drop code kept after delivery (the live code is cleared) so admin can still see what was used. */
        deliveryOtpArchive: { type: String, default: '', select: false },
        deliveryVerification: {
            type: deliveryVerificationSchema,
            default: () => ({})
        },
        /** Seller handover OTP for single-store orders (pickups[] is only filled for multi-store). */
        pickupOtp: { type: String, default: '', select: false },
        pickupOtpVerified: { type: Boolean, default: false },
        /** Latest rider location for this specific order (GeoJSON Point) */
        lastRiderLocation: {
            type: geoPointSchema,
            default: undefined
        }
    },
    {
        collection: 'quick_orders',
        timestamps: true
    }
);

orderSchema.index({ 'deliveryAddress.location': '2dsphere' });
orderSchema.index({ lastRiderLocation: '2dsphere' });
orderSchema.index({ orderType: 1, sessionId: 1, createdAt: -1 });
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ restaurantId: 1, orderStatus: 1, createdAt: -1 });
orderSchema.index({ 'dispatch.deliveryPartnerId': 1, orderStatus: 1 });
orderSchema.index({ 'dispatch.status': 1, orderStatus: 1 });
orderSchema.index({ 'payment.status': 1, createdAt: -1 });
orderSchema.index({ 'payment.method': 1, createdAt: -1 });
orderSchema.index({ orderStatus: 1, scheduledAt: 1 });
orderSchema.index({ 'payment.cod.advanceStatus': 1 });
orderSchema.index({ 'dispatch.offeredTo.partnerId': 1, orderStatus: 1 });

// Food's lifecycle helpers (pickup progress, legs) read `isMultiRestaurant`; for QC that is a multi-store order.
orderSchema.virtual('isMultiRestaurant').get(function isMultiRestaurant() {
    return Boolean(this.isMultiSeller);
});
orderSchema.index({ deliveryMode: 1, createdAt: -1 });
orderSchema.index({ restaurantId: 1, deliveryMode: 1, createdAt: -1 });
orderSchema.index({ orderType: 1, adminDeletedAt: 1, createdAt: -1 });
orderSchema.index({ orderType: 1, orderStatus: 1, createdAt: -1 });

const LOCKED_MONEY_PATHS = [
    'pricing.subtotal',
    'pricing.tax',
    'pricing.packagingFee',
    'pricing.deliveryFee',
    'pricing.totalDeliveryFee',
    'pricing.userDeliveryFee',
    'pricing.restaurantDeliveryFee',
    'pricing.platformFee',
    'pricing.discount',
    'pricing.restaurantCommissionPercentage',
    'pricing.restaurantCommission',
    'pricing.total',
    'pricing.currency',
    'pricing.couponCode',
    'pricing.appliedCoupon',
    'pricing.referralDiscount',
    'riderEarning',
    'sharedRiderEarning',
    'platformProfit',
    'payment.method',
    'payment.amountDue',
];

orderSchema.pre('save', function blockLockedFinancialMutations(next) {
    if (this.isNew || !this.financialsLocked) return next();
    // Allow the save that first engages the lock (delivery / capture).
    if (this.isModified('financialsLocked')) return next();

    const blocked = LOCKED_MONEY_PATHS.filter((path) => this.isModified(path));
    if (blocked.length) {
        return next(
            new Error(
                `Order financial fields are locked after delivery/capture (${blocked.join(', ')})`,
            ),
        );
    }
    return next();
});

orderSchema.plugin(whatsappOrderStatusPlugin, {
    statusPath: 'orderStatus',
    delivered: ['delivered'],
    cancelled: ['cancelled_by_user', 'cancelled_by_restaurant', 'cancelled_by_admin', 'cancelled_by_system'],
    refundPath: 'payment.refund.status',
    orderIdOf: (o) => o.orderId,
    usageRef: () => 'quick_order',
    pushRefund: true,
});

orderSchema.plugin(zoneScopePlugin, { filter: byQuickOrders });
export const QuickOrder = mongoose.model('QuickOrder', orderSchema, 'quick_orders');
