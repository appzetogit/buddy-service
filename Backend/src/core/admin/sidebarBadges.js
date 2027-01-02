/**
 * Red counts on the admin sidebar (Marketplace and Taxi here; Food counts live in the food admin
 * service) and the live "something changed" signal that makes the panel refetch them.
 *
 * Each filter is the one the matching admin page lists by, so the number agrees with the list.
 */
import { GigOfferDay } from '../../modules/common/gigs/gigOffer.model.js';
import mongoose from 'mongoose';
import { logger } from '../../utils/logger.js';

import { QuickOrder } from '../../modules/quick-commerce/models/quickOrder.model.js';
import { QuickSupportTicket } from '../../modules/quick-commerce/models/supportTicket.model.js';
import { QuickReview } from '../../modules/quick-commerce/models/review.model.js';
import { SellerCoupon } from '../../modules/quick-commerce/models/sellerCoupon.model.js';
import { Seller } from '../../modules/quick-commerce/seller/models/seller.model.js';
import { SellerReturn } from '../../modules/quick-commerce/seller/models/sellerReturn.model.js';
import { SellerTransaction } from '../../modules/quick-commerce/seller/models/sellerTransaction.model.js';
import { QuickCategory } from '../../modules/quick-commerce/models/category.model.js';
import { QuickProduct } from '../../modules/quick-commerce/models/product.model.js';
import { FoodCategory } from '../../modules/food/admin/models/category.model.js';
import { FoodUser } from '../users/user.model.js';
import { FeedbackExperience } from '../../modules/food/admin/models/feedbackExperience.model.js';
import { AccountDeletion } from '../../modules/food/admin/models/accountDeletion.model.js';
import { Driver } from '../../modules/taxi/driver/models/Driver.js';
import { Ride } from '../../modules/taxi/user/models/Ride.js';
import { WithdrawalRequest } from '../../modules/taxi/admin/models/WithdrawalRequest.js';
import { SupportTicket } from '../../modules/taxi/support/models/SupportTicket.js';
import { SafetyAlert } from '../../modules/taxi/common/models/SafetyAlert.js';

import { FoodRestaurant } from '../../modules/food/restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner } from '../../modules/food/delivery/models/deliveryPartner.model.js';
import { FoodItem } from '../../modules/food/admin/models/food.model.js';
import { FoodAddon } from '../../modules/food/restaurant/models/foodAddon.model.js';
import { FoodOffer } from '../../modules/food/admin/models/offer.model.js';
import { FoodOrder } from '../../modules/food/orders/models/order.model.js';
import { FoodDiningRequest } from '../../modules/food/dining/models/diningRequest.model.js';
import { FoodRestaurantWithdrawal } from '../../modules/food/restaurant/models/foodRestaurantWithdrawal.model.js';
import { FoodDeliveryWithdrawal } from '../../modules/food/delivery/models/foodDeliveryWithdrawal.model.js';
import { FoodSupportTicket } from '../../modules/food/user/models/supportTicket.model.js';
import { DeliverySupportTicket } from '../../modules/food/delivery/models/supportTicket.model.js';
import { FoodEarningAddonHistory } from '../../modules/food/admin/models/earningAddonHistory.model.js';
import { FoodSafetyEmergencyReport } from '../../modules/food/admin/models/safetyEmergencyReport.model.js';

const WATCHED_MODELS = [
    QuickOrder, QuickSupportTicket, QuickReview, SellerCoupon, Seller, SellerReturn, SellerTransaction,
    Driver, Ride, WithdrawalRequest, SupportTicket, SafetyAlert,
    FoodRestaurant, FoodDeliveryPartner, FoodItem, FoodAddon, FoodOffer, FoodOrder, FoodDiningRequest,
    FoodRestaurantWithdrawal, FoodDeliveryWithdrawal, FoodSupportTicket, DeliverySupportTicket,
    FoodEarningAddonHistory, FoodSafetyEmergencyReport,
    QuickCategory, QuickProduct, FoodCategory, FoodUser, FeedbackExperience, AccountDeletion,
];

// One failing count must not blank every other badge.
const count = (query) => query.then((n) => n, (err) => {
    logger.warn(`Sidebar badge count failed: ${err.message}`);
    return 0;
});

const pendingTaxiDrivers = async () => {
    // Same list the Pending Drivers page asks for (it also hides Food/Marketplace-only drivers).
    const { listDrivers } = await import('../../modules/taxi/admin/services/adminService.js');
    const result = await listDrivers({ status: 'pending', limit: 1 });
    return result?.paginator?.total || 0;
};

// Orders and rides booked ahead that no gig rider will take: the admin has to assign one.
const unassignedScheduled = async () => {
    const { listScheduledPending } = await import('../../modules/common/gigs/gig.scheduled.service.js');
    return (await listScheduledPending({})).needsAttention || 0;
};

// Rows created after the admin last opened that list; no usable date means nothing is "new".
const newSince = (model, since, field = 'createdAt') => {
    const date = new Date(typeof since === 'string' ? since : NaN);
    return Number.isNaN(date.getTime()) ? Promise.resolve(0) : count(model.countDocuments({ [field]: { $gt: date } }));
};

export async function getMarketplaceAndTaxiCounts(seen = {}) {
    const entries = {
        foodCategories: count(FoodCategory.countDocuments({
            $or: [{ approvalStatus: 'pending' }, { approvalStatus: { $exists: false }, isApproved: false }],
        })),
        qcCategories: count(QuickCategory.countDocuments({ approvalStatus: 'pending' })),
        qcProducts: count(QuickProduct.countDocuments({ approvalStatus: 'pending' })),
        gigScheduled: count(unassignedScheduled()),
        gigOffers: count(GigOfferDay.countDocuments({ status: 'completed' })),
        newCustomers: newSince(FoodUser, seen.newCustomers),
        newQcCustomers: newSince(FoodUser, seen.newQcCustomers),
        newTaxiUsers: newSince(FoodUser, seen.newTaxiUsers),
        newFeedback: newSince(FeedbackExperience, seen.newFeedback),
        newDeletedAccounts: newSince(AccountDeletion, seen.newDeletedAccounts, 'deletedAt'),

        qcSellers: count(Seller.countDocuments({
            accountStatus: { $ne: 'deleted' },
            $or: [{ approvalStatus: 'pending' }, { 'pendingProfileChanges.hasPendingUpdate': true }],
        })),
        qcOrders: count(QuickOrder.countDocuments({
            orderType: { $in: ['quick', 'mixed'] },
            $or: [{ orderStatus: 'pending' }, { workflowStatus: { $in: ['CREATED', 'SELLER_PENDING'] } }],
        })),
        qcReturns: count(SellerReturn.countDocuments({ returnStatus: 'return_requested' })),
        qcWithdrawals: count(SellerTransaction.countDocuments({ type: 'Withdrawal', status: { $in: ['Pending', 'Processing'] } })),
        qcSupportTickets: count(QuickSupportTicket.countDocuments({ status: 'open' })),
        qcCouponRequests: count(SellerCoupon.countDocuments({ status: 'Pending' })),
        qcReviews: count(QuickReview.countDocuments({ status: 'pending' })),

        taxiPendingDrivers: count(pendingTaxiDrivers()),
        taxiDeletionRequests: count(Driver.countDocuments({ 'deletionRequest.status': { $in: ['pending', 'requested'] }, deletedAt: null })),
        taxiWithdrawals: count(WithdrawalRequest.countDocuments({ status: 'pending' })),
        taxiSupportTickets: count(SupportTicket.countDocuments({ status: 'pending' })),
        taxiSos: count(SafetyAlert.countDocuments({ status: 'active' })),
        // Booked but no driver has taken it yet.
        taxiTrips: count(Ride.countDocuments({ status: 'searching', serviceType: { $ne: 'parcel' }, adminDeletedAt: null })),
        taxiDeliveries: count(Ride.countDocuments({ status: 'searching', serviceType: 'parcel', adminDeletedAt: null })),
    };
    const values = await Promise.all(Object.values(entries));
    return Object.fromEntries(Object.keys(entries).map((key, i) => [key, values[i]]));
}

/**
 * Inserts and deletes always matter; updates only when a status-like field moved, so driver
 * location pings and other chatter never reach the app.
 */
export const badgeStreamPipeline = (collections) => [
    {
        $match: {
            'ns.coll': { $in: collections },
            $or: [
                { operationType: { $in: ['insert', 'delete', 'replace'] } },
                {
                    $expr: {
                        $anyElementTrue: {
                            $map: {
                                input: { $objectToArray: { $ifNull: ['$updateDescription.updatedFields', {}] } },
                                as: 'field',
                                in: { $regexMatch: { input: '$$field.k', regex: 'status|deletedat|pendingprofilechanges', options: 'i' } },
                            },
                        },
                    },
                },
            ],
        },
    },
    { $project: { operationType: 1 } },
];

/**
 * Tell every open admin panel to refetch its badges when the database changes, whoever wrote it
 * (apps, website, workers). Each server process watches for itself and signals only its own
 * sockets, so a clustered deployment sends each admin one signal.
 */
export function watchSidebarBadges(io) {
    let timer = null;
    const signal = () => {
        if (timer) return; // a burst of writes becomes one refetch
        timer = setTimeout(() => {
            timer = null;
            io.local.to('admin_broadcast').emit('admin_badges_changed');
        }, 2000);
        timer.unref?.();
    };

    const open = () => {
        const collections = WATCHED_MODELS.map((model) => model.collection.collectionName);
        const stream = mongoose.connection.db.watch(badgeStreamPipeline(collections));
        stream.on('change', signal);
        stream.once('error', (err) => {
            stream.close().catch(() => {});
            // 40573: a standalone MongoDB (local development) has no change streams. The panel still polls.
            if (err?.code === 40573) return logger.warn('Live sidebar badges need a MongoDB replica set; polling only.');
            logger.warn(`Sidebar badge stream stopped, reopening: ${err.message}`);
            setTimeout(open, 30000).unref?.();
        });
    };
    open();
}
