import { timeSlotFromBody } from '../../shared/timeSlot.js';
import { prepTimeFields } from '../../shared/prepTime.js';
import mongoose from 'mongoose';

import { idsFor } from '../../../../core/admin/zoneScope.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { isRestaurantBanned, LEGACY_ADMIN_BAN_REASON } from '../../restaurant/utils/restaurantBan.util.js';
import { mergePendingProfileIntoSet } from '../../restaurant/services/restaurantProfileReview.service.js';
import { buildRawDownloadUrlFromFileUrl } from '../../../../services/localUpload.service.js';
import {
    collectImageAssetsFromRestaurant,
    deleteCollectedImageAssets,
    deleteFoodImageAsset,
} from '../../services/foodImage.service.js';
import { FoodDeliveryPartner } from '../../delivery/models/deliveryPartner.model.js';
import { BuddyIdentity } from '../../../../core/identity/buddyIdentity.model.js';
import { DeliverySupportTicket } from '../../delivery/models/supportTicket.model.js';
import { FoodZone } from '../models/zone.model.js';
import { userZoneFilterFromQuery } from '../../../../utils/userZoneFilter.js';
import { gigPayoutTotal } from '../../../common/gigs/gig.service.js';
import { membershipTotals } from '../../../../core/membership/membership.service.js';
import { FoodOfferBanner } from '../models/offerBanner.model.js';
import { FoodOrderRejectionReason } from '../models/orderRejectionReason.model.js';
import { FoodCategory } from '../models/category.model.js';
import { FoodItem } from '../models/food.model.js';
import { FoodOffer } from '../models/offer.model.js';
import { FoodOfferUsage } from '../models/offerUsage.model.js';
import {
    getOfferAnalytics,
    getOfferUsageHistory,
    buildAdminOfferUpdate,
    getCreatedByType,
    COUPON_CATEGORY,
    logOfferAction,
} from './offer.service.js';
import { DeliveryBonusTransaction } from '../models/deliveryBonusTransaction.model.js';
import { FoodDeliverySalaryPayment } from '../models/deliverySalaryPayment.model.js';
import { FoodEarningAddon } from '../models/earningAddon.model.js';
import { FoodEarningAddonHistory } from '../models/earningAddonHistory.model.js';
import { FoodRestaurantCommission } from '../models/restaurantCommission.model.js';
import { FoodDeliveryCommissionRule } from '../models/deliveryCommissionRule.model.js';
import { FoodPeakHourRule } from '../models/peakHourRule.model.js';
import { resolveActivePeakHourSurcharge } from '../../orders/services/order.helpers.js';
import { FoodFeeSettings } from '../models/feeSettings.model.js';
import { FoodDeliveryBoySettings } from '../models/deliveryBoySettings.model.js';
import {
    clampMaxConcurrentOrders,
    DEFAULT_MAX_CONCURRENT_ORDERS,
} from '../../orders/services/rider-capacity.service.js';
import { FeedbackExperience } from '../models/feedbackExperience.model.js';
import { FoodUser } from '../../../../core/users/user.model.js';
import { FoodRefreshToken } from '../../../../core/refreshTokens/refreshToken.model.js';
import { FoodDeliveryCashLimit } from '../models/deliveryCashLimit.model.js';
import { FoodDeliveryEmergencyHelp } from '../models/deliveryEmergencyHelp.model.js';
import { FoodReferralSettings } from '../models/referralSettings.model.js';
import { FoodReferralLog } from '../models/referralLog.model.js';
import { FoodSafetyEmergencyReport } from '../models/safetyEmergencyReport.model.js';
import { FoodAddon } from '../../restaurant/models/foodAddon.model.js';
import { FoodSupportTicket } from '../../user/models/supportTicket.model.js';
import { FoodRestaurantSupportTicket } from '../../restaurant/models/supportTicket.model.js';
import { FoodOrder } from '../../orders/models/order.model.js';
import {
    createRestaurant,
    CREATION_SOURCE,
    checkRestaurantPhoneAvailability,
    checkRestaurantEmailAvailability,
} from '../../restaurant/services/restaurantCreation.service.js';
import {
    getOutletTimingsForRestaurant,
    parseOutletTimingsInput,
    legacyRestaurantToOutletTimings,
    upsertOutletTimingsForRestaurant,
    getDefaultOutletTimingsShape,
} from '../../restaurant/services/outletTimings.service.js';
import { FoodTransaction } from '../../orders/models/foodTransaction.model.js';
import { FoodRestaurantWithdrawal } from '../../restaurant/models/foodRestaurantWithdrawal.model.js';
import { FoodDeliveryWithdrawal } from '../../delivery/models/foodDeliveryWithdrawal.model.js';
import { FoodDiningRequest } from '../../dining/models/diningRequest.model.js';
import { getMarketplaceAndTaxiCounts } from '../../../../core/admin/sidebarBadges.js';
import { FoodDeliveryWallet } from '../../delivery/models/deliveryWallet.model.js';
import { FoodDeliveryCashDeposit } from '../../delivery/models/foodDeliveryCashDeposit.model.js';
import { riderOrders } from '../../delivery/services/riderOrderSources.js';
import { getRiderCashSummaries, getCashLimits } from '../../delivery/services/riderCash.service.js';
import {
    backfillLegacyCategoryWorkflow,
    categoryAllowsFoodType,
    GLOBAL_CATEGORY_FILTER,
    normalizeCategoryFoodTypeScope,
    serializeCategoryForResponse
} from '../../shared/categoryWorkflow.js';
import {
    extractRawFoodVariants,
    getFoodDisplayPrice,
    hasFoodVariants,
    normalizeFoodVariantsInput,
    serializeFoodVariants
} from './foodVariant.service.js';

const parseBooleanLike = (value, fieldName) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (['true', '1', 'yes', 'y', 'on', 'active'].includes(normalized)) return true;
        if (['false', '0', 'no', 'n', 'off', 'inactive'].includes(normalized)) return false;
    }
    throw new ValidationError(`${fieldName} must be a boolean`);
};

const toFiniteNumber = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const num = typeof value === 'number' ? value : Number(String(value).trim());
    return Number.isFinite(num) ? num : null;
};

const normalizeRestaurantTime = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return '';

    const toHHMM = (hour, minute) => {
        const h = Number(hour);
        const m = Number(minute);
        if (!Number.isFinite(h) || !Number.isFinite(m)) return '';
        if (h < 0 || h > 23 || m < 0 || m > 59) return '';
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    };

    const hhmm = raw.match(/^(\d{1,2}):(\d{2})$/);
    if (hhmm) return toHHMM(hhmm[1], hhmm[2]);

    const ampm = raw.match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])$/);
    if (ampm) {
        let hour = Number(ampm[1]);
        const minute = Number(ampm[2]);
        const period = ampm[3].toUpperCase();
        if (!Number.isFinite(hour) || !Number.isFinite(minute)) return '';
        if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return '';
        if (period === 'AM') hour = hour === 12 ? 0 : hour;
        if (period === 'PM') hour = hour === 12 ? 12 : hour + 12;
        return toHHMM(hour, minute);
    }

    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
        return toHHMM(parsed.getHours(), parsed.getMinutes());
    }

    return '';
};

const timeToMinutes = (value) => {
    const normalized = normalizeRestaurantTime(value);
    if (!normalized) return null;
    const [h, m] = normalized.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
};

const validateOpeningClosingTimes = (openingTime, closingTime) => {
    const open = timeToMinutes(openingTime);
    const close = timeToMinutes(closingTime);
    if (open === null || close === null) return;
    if (open === close) {
        throw new ValidationError('Opening time and closing time cannot be same');
    }
    if (close < open) {
        throw new ValidationError('Closing time cannot be less than opening time');
    }
};

export async function getRestaurantComplaints(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 500);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const filter = { type: 'order' };
    if (query.status && query.status !== 'all') filter.status = query.status;
    if (query.complaintType && query.complaintType !== 'all') filter.issueType = query.complaintType;
    if (query.restaurantId && mongoose.Types.ObjectId.isValid(query.restaurantId)) {
        filter.restaurantId = new mongoose.Types.ObjectId(query.restaurantId);
    }
    if (query.search) {
        const searchRegex = { $regex: String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
        const restaurantIds = await FoodRestaurant.find({ restaurantName: searchRegex }).select('_id').lean();
        const userIds = await FoodUser.find({ name: searchRegex }).select('_id').lean();
        const orderIds = await FoodOrder.find({ orderId: searchRegex }).select('_id').lean();

        filter.$or = [
            { restaurantId: { $in: restaurantIds.map(r => r._id) } },
            { userId: { $in: userIds.map(u => u._id) } },
            { orderId: { $in: orderIds.map(o => o._id) } },
            { description: searchRegex },
            { issueType: searchRegex }
        ];
    }
    const fromDate = query.fromDate || query.startDate;
    const toDate = query.toDate || query.endDate;
    if (fromDate && toDate) {
        filter.createdAt = { $gte: new Date(fromDate), $lte: new Date(toDate) };
    }

    const [complaints, total] = await Promise.all([
        FoodSupportTicket.find(filter)
            .populate('userId', 'name phone profileImage')
            .populate('restaurantId', 'restaurantName profileImage area city')
            .populate('orderId', 'orderId orderStatus pricing createdAt')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        FoodSupportTicket.countDocuments(filter)
    ]);

    return { complaints, total, page, limit };
}

export async function globalSearch(query = '') {
    const term = String(query).trim();
    if (!term) return [];
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = { $regex: escaped, $options: 'i' };

    const [orders, users, restaurants, items, categories, addons] = await Promise.all([
        FoodOrder.find({
            $or: [{ orderId: regex }, { orderStatus: regex }]
        })
            .limit(5)
            .select('orderId orderStatus createdAt')
            .lean(),
        FoodUser.find({
            $or: [{ name: regex }, { email: regex }, { phone: regex }],
            role: 'USER'
        })
            .limit(5)
            .select('name email phone')
            .lean(),
        FoodRestaurant.find({
            $or: [{ restaurantName: regex }, { ownerName: regex }, { city: regex }]
        })
            .limit(5)
            .select('restaurantName city area status')
            .lean(),
        FoodItem.find({
            $or: [{ name: regex }, { description: regex }]
        })
            .limit(5)
            .select('name description price')
            .lean(),
        FoodCategory.find({ name: regex })
            .limit(3)
            .select('name image')
            .lean(),
        FoodAddon.find({ name: regex })
            .limit(3)
            .select('name price')
            .lean()
    ]);

    const results = [];

    orders.forEach(o => results.push({
        id: o._id,
        type: 'Order',
        title: `#${o.orderId}`,
        description: `Status: ${o.orderStatus}`,
        path: `/admin/food/orders/all?orderId=${o._id}`
    }));

    users.forEach(u => results.push({
        id: u._id,
        type: 'User',
        title: u.name || 'Unnamed',
        description: `${u.email || u.phone || ''}`,
        path: `/admin/food/customers?userId=${u._id}`
    }));

    restaurants.forEach(r => results.push({
        id: r._id,
        type: 'Restaurant',
        title: r.restaurantName,
        description: `${r.area || ''}, ${r.city || ''} (${r.status})`,
        path: `/admin/food/restaurants?restaurantId=${r._id}`
    }));

    items.forEach(i => results.push({
        id: i._id,
        type: 'Product',
        title: i.name,
        description: `Price: â‚¹${i.price}`,
        path: `/admin/food/foods?productId=${i._id}`
    }));

    categories.forEach(c => results.push({
        id: c._id,
        type: 'Category',
        title: c.name,
        description: 'Menu Category',
        path: `/admin/food/categories`
    }));

    addons.forEach(a => results.push({
        id: a._id,
        type: 'Addon',
        title: a.name,
        description: `Price: â‚¹${a.price}`,
        path: `/admin/food/addons`
    }));

    return results;
}

export async function updateRestaurantComplaint(id, updateData) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        throw new ValidationError('Invalid complaint ID');
    }
    const update = {};
    if (updateData.status) update.status = updateData.status;
    if (updateData.adminResponse !== undefined) update.adminResponse = updateData.adminResponse;

    const updated = await FoodSupportTicket.findByIdAndUpdate(
        id,
        { $set: update },
        { new: true }
    ).lean();

    if (!updated) throw new ValidationError('Complaint not found');
    return updated;
}

export async function getRestaurants(query) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 100, 1), 1000);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;
    const status = query.status;
    const filter = {};
    if (status && ['pending', 'approved', 'rejected', 'banned'].includes(status)) {
        if (status === 'approved') {
            filter.$and = [
                ...(Array.isArray(filter.$and) ? filter.$and : []),
                {
                    $or: [
                        { status: { $in: ['approved', 'banned'] } },
                        { status: 'rejected', rejectionReason: LEGACY_ADMIN_BAN_REASON },
                        {
                            status: 'rejected',
                            isActive: false,
                            onboardingStatus: 'APPROVED',
                        },
                        { bannedAt: { $exists: true, $ne: null } },
                    ],
                },
            ];
        } else {
            filter.status = status;
        }
    }
    const searchTerm = String(query.search || '').trim();
    if (searchTerm) {
        const escaped = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escaped, 'i');
        filter.$or = [
            { restaurantName: regex },
            { ownerName: regex },
            { ownerPhone: regex },
        ];
    }
    if (query.isActive === 'true' || query.isActive === true) {
        filter.isActive = true;
    } else if (query.isActive === 'false' || query.isActive === false) {
        filter.isActive = false;
    }
    if (query.zoneId && mongoose.Types.ObjectId.isValid(query.zoneId)) {
        filter.zoneId = new mongoose.Types.ObjectId(query.zoneId);
    }
    // One owner's outlets: pass the main restaurant id as brandId.
    if (query.brandId && mongoose.Types.ObjectId.isValid(query.brandId)) {
        const root = new mongoose.Types.ObjectId(query.brandId);
        filter.$and = [...(Array.isArray(filter.$and) ? filter.$and : []), { $or: [{ _id: root }, { parentRestaurantId: root }] }];
    }

    // Approved list only: document status tags, counts and the ?docs= filter.
    let docs = null;
    if (status === 'approved') {
        const { classifyDocs } = await import('../../../../core/verification/verification.service.js');
        docs = await classifyDocs('restaurant', { ...filter });
        if (['complete', 'pending', 'hold'].includes(query.docs)) filter._id = { $in: docs.idsWith(query.docs) };
    }

    const statsFilter = { ...filter };
    delete statsFilter.isActive;

    const [restaurants, total, activeCount, inactiveCount] = await Promise.all([
        FoodRestaurant.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .select('-__v')
            .populate('zoneId', 'name zoneName serviceLocation isActive')
            .lean(),
        FoodRestaurant.countDocuments(filter),
        FoodRestaurant.countDocuments({ ...statsFilter, isActive: true }),
        FoodRestaurant.countDocuments({ ...statsFilter, isActive: false }),
    ]);
    for (const r of restaurants) {
        const result = docs?.byId.get(String(r._id));
        if (result) Object.assign(r, { docStatus: result.status, missingDocs: result.missing });
    }
    // Multi-outlet: tell the list which rows are a brand's main restaurant / outlets.
    const brandRoots = [...new Set(restaurants.map((r) => String(r.parentRestaurantId || r._id)))];
    if (brandRoots.length) {
        const parentIdsToFetch = restaurants.filter((r) => r.parentRestaurantId).map((r) => r.parentRestaurantId);
        const [kids, parentRows] = await Promise.all([
            FoodRestaurant.aggregate([
                { $match: { parentRestaurantId: { $in: brandRoots.map((i) => new mongoose.Types.ObjectId(i)) } } },
                { $group: { _id: '$parentRestaurantId', n: { $sum: 1 }, names: { $push: '$restaurantName' } } },
            ]),
            parentIdsToFetch.length
                ? FoodRestaurant.find({ _id: { $in: parentIdsToFetch } }).select('restaurantName').lean()
                : Promise.resolve([]),
        ]);
        const kidCount = new Map(kids.map((k) => [String(k._id), k.n]));
        const kidNames = new Map(kids.map((k) => [String(k._id), k.names]));
        const parentNames = new Map(parentRows.map((p) => [String(p._id), p.restaurantName]));
        for (const r of restaurants) {
            r.outletCount = kidCount.get(String(r._id)) || 0;
            r.outletNames = kidNames.get(String(r._id)) || [];
            if (r.parentRestaurantId) r.mainRestaurantName = parentNames.get(String(r.parentRestaurantId)) || '';
        }
    }
    return { restaurants, total, page, limit, activeCount, inactiveCount, docCounts: docs?.counts };
}

export async function getRestaurantMenuPdfDownloadUrl(restaurantId) {
    if (!restaurantId || !mongoose.Types.ObjectId.isValid(restaurantId)) {
        throw new ValidationError('Invalid restaurant id');
    }

    const restaurant = await FoodRestaurant.findById(restaurantId)
        .select('menuPdf restaurantName')
        .lean();

    if (!restaurant || !restaurant.menuPdf) return null;

    const url = buildRawDownloadUrlFromFileUrl(restaurant.menuPdf, { fileName: 'menu.pdf' });
    return { url };
}

const CANCELLED_ORDER_STATUSES = ['cancelled_by_user', 'cancelled_by_restaurant', 'cancelled_by_admin'];
const PENDING_ORDER_STATUSES = ['created', 'confirmed', 'preparing', 'ready_for_pickup', 'picked_up'];
const DASHBOARD_PENDING_ORDER_STATUSES = ['created', 'confirmed'];
const DASHBOARD_PROCESSING_ORDER_STATUSES = ['preparing', 'ready_for_pickup'];
const DELIVERED_ORDER_STATUS_EXPR = { $eq: ['$orderStatus', 'delivered'] };
const DASHBOARD_DERIVED_PLATFORM_FEE_EXPR = {
    $max: [
        0,
        {
            $subtract: [
                {
                    $subtract: [
                        {
                            $subtract: [
                                {
                                    $subtract: [
                                        { $ifNull: ['$pricing.total', 0] },
                                        { $ifNull: ['$pricing.subtotal', 0] }
                                    ]
                                },
                                { $ifNull: ['$pricing.packagingFee', 0] }
                            ]
                        },
                        { $ifNull: ['$pricing.deliveryFee', 0] }
                    ]
                },
                {
                    $subtract: [
                        { $ifNull: ['$pricing.tax', 0] },
                        { $ifNull: ['$pricing.discount', 0] }
                    ]
                }
            ]
        }
    ]
};
const DASHBOARD_PLATFORM_FEE_EXPR = {
    $ifNull: ['$pricing.platformFee', DASHBOARD_DERIVED_PLATFORM_FEE_EXPR]
};
const DASHBOARD_DELIVERY_FEE_EXPR = {
    $ifNull: [
        '$pricing.deliveryFee',
        {
            $ifNull: [
                '$deliveryPartnerSettlement',
                { $ifNull: ['$riderEarning', 0] }
            ]
        }
    ]
};

const getDateRangeByPeriod = (periodRaw) => {
    const period = String(periodRaw || 'overall').trim().toLowerCase();
    if (!period || period === 'overall' || period === 'all') return null;

    const now = new Date();
    const start = new Date(now);
    const end = new Date(now);

    if (period === 'today') {
        start.setHours(0, 0, 0, 0);
        end.setHours(23, 59, 59, 999);
        return { start, end };
    }

    if (period === 'week') {
        start.setHours(0, 0, 0, 0);
        start.setDate(start.getDate() - start.getDay());
        end.setTime(start.getTime());
        end.setDate(start.getDate() + 6);
        end.setHours(23, 59, 59, 999);
        return { start, end };
    }

    if (period === 'month') {
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
        return { start: monthStart, end: monthEnd };
    }

    if (period === 'year') {
        const yearStart = new Date(now.getFullYear(), 0, 1);
        const yearEnd = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
        return { start: yearStart, end: yearEnd };
    }

    return null;
};

const formatMonthShort = (year, monthIndex) =>
    new Date(year, monthIndex, 1).toLocaleString('en-IN', { month: 'short' });

export async function getDashboardStats(query = {}) {
    const periodRange = getDateRangeByPeriod(query.period);
    const zoneId = query.zoneId && mongoose.Types.ObjectId.isValid(query.zoneId)
        ? new mongoose.Types.ObjectId(query.zoneId)
        : null;

    const orderMatch = {
        $or: [
            { "payment.method": { $in: ["cash", "wallet"] } },
            { "payment.status": { $in: ["paid", "authorized", "captured", "settled", "refunded"] } },
        ],
    };
    if (periodRange) {
        orderMatch.createdAt = { $gte: periodRange.start, $lte: periodRange.end };
    }
    if (zoneId) {
        orderMatch.zoneId = zoneId;
    }

    const restaurantMatch = {};
    if (zoneId) {
        restaurantMatch.zoneId = zoneId;
    }

    // A picked zone, or an employee's own zones (the restaurant query is already limited to them):
    // foods, addons and customers then follow the zone's restaurants / orders.
    const zoneRestricted = Boolean(zoneId) || Boolean(idsFor('food'));
    const zoneRestaurantIds = zoneRestricted
        ? await FoodRestaurant.find(zoneId ? { zoneId } : {}).distinct('_id')
        : null;
    const zoneScopedRestaurantMatch = zoneRestricted
        ? { restaurantId: { $in: zoneRestaurantIds || [] } }
        : {};

    const [
        orderTotalsAgg,
        monthlyAgg,
        restaurantsTotal,
        restaurantsPending,
        deliveryTotal,
        deliveryPending,
        foodsTotal,
        addonsTotal,
        customersTotal,
        recentPendingRestaurants,
        recentPendingDelivery,
        recentPendingOrders,
        recentDeliveredOrders,
        recentCancelledOrders,
        recentCustomers
    ] = await Promise.all([
        FoodOrder.aggregate([
            { $match: orderMatch },
            {
                $group: {
                    _id: null,
                    totalOrders: { $sum: 1 },
                    delivered: { $sum: { $cond: [{ $eq: ['$orderStatus', 'delivered'] }, 1, 0] } },
                    cancelled: {
                        $sum: {
                            $cond: [{ $in: ['$orderStatus', CANCELLED_ORDER_STATUSES] }, 1, 0]
                        }
                    },
                    pending: {
                        $sum: {
                            $cond: [{ $in: ['$orderStatus', PENDING_ORDER_STATUSES] }, 1, 0]
                        }
                    },
                    dashboardPending: {
                        $sum: {
                            $cond: [{ $in: ['$orderStatus', DASHBOARD_PENDING_ORDER_STATUSES] }, 1, 0]
                        }
                    },
                    dashboardProcessing: {
                        $sum: {
                            $cond: [{ $in: ['$orderStatus', DASHBOARD_PROCESSING_ORDER_STATUSES] }, 1, 0]
                        }
                    },
                    revenueTotal: { 
                        $sum: { 
                            $cond: [DELIVERED_ORDER_STATUS_EXPR, { $ifNull: ['$pricing.total', 0] }, 0] 
                        } 
                    },
                    commissionTotal: { 
                        $sum: { 
                            $cond: [DELIVERED_ORDER_STATUS_EXPR, { $ifNull: ['$pricing.restaurantCommission', 0] }, 0] 
                        } 
                    },
                    platformFeeTotal: { 
                        $sum: { 
                            $cond: [DELIVERED_ORDER_STATUS_EXPR, DASHBOARD_PLATFORM_FEE_EXPR, 0] 
                        } 
                    },
                    deliveryFeeTotal: { 
                        $sum: { 
                            $cond: [DELIVERED_ORDER_STATUS_EXPR, DASHBOARD_DELIVERY_FEE_EXPR, 0] 
                        } 
                    },
                    gstTotal: { 
                        $sum: { 
                            $cond: [DELIVERED_ORDER_STATUS_EXPR, { $ifNull: ['$pricing.tax', 0] }, 0] 
                        } 
                    },
                    adminNetProfit: { 
                        $sum: { 
                            $cond: [DELIVERED_ORDER_STATUS_EXPR, { $ifNull: ['$platformProfit', 0] }, 0] 
                        } 
                    },
                    platformSubsidyTotal: {
                        $sum: {
                            $cond: [
                              DELIVERED_ORDER_STATUS_EXPR,
                              { $ifNull: ['$pricing.platformSubsidy', 0] },
                              0,
                            ],
                        },
                    },
                    riderPayoutTotal: {
                        $sum: {
                            $cond: [
                              DELIVERED_ORDER_STATUS_EXPR,
                              {
                                $add: [
                                  { $ifNull: ['$riderEarning', 0] },
                                  { $ifNull: ['$sharedRiderEarning', 0] },
                                ],
                              },
                              0,
                            ],
                        },
                    },
                }
            }
        ]),
        FoodOrder.aggregate([
            {
                $match: {
                    ...orderMatch,
                    createdAt: {
                        $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1),
                        $lte: new Date()
                    }
                }
            },
            {
                $group: {
                    _id: {
                        year: { $year: '$createdAt' },
                        month: { $month: '$createdAt' }
                    },
                    orders: { $sum: 1 },
                    revenue: { 
                        $sum: { 
                            $cond: [{ $eq: ['$orderStatus', 'delivered'] }, { $ifNull: ['$pricing.total', 0] }, 0] 
                        } 
                    },
                    commission: {
                        $sum: {
                            $cond: [
                                { $eq: ['$orderStatus', 'delivered'] },
                                { $ifNull: ['$platformProfit', { $ifNull: ['$pricing.platformFee', 0] }] },
                                0
                            ]
                        }
                    }
                }
            },
            { $sort: { '_id.year': 1, '_id.month': 1 } }
        ]),
        FoodRestaurant.countDocuments({ ...restaurantMatch, status: 'approved' }),
        FoodRestaurant.countDocuments({ ...restaurantMatch, status: 'pending' }),
        FoodDeliveryPartner.countDocuments({ status: 'approved' }),
        FoodDeliveryPartner.countDocuments({ status: 'pending' }),
        FoodItem.countDocuments({ approvalStatus: 'approved', ...zoneScopedRestaurantMatch }),
        FoodAddon.countDocuments({ approvalStatus: 'approved', isDeleted: { $ne: true }, ...zoneScopedRestaurantMatch }),
        zoneRestricted
            ? FoodOrder.distinct('userId', { ...orderMatch, userId: { $ne: null } }).then((ids) => ids.length)
            : FoodUser.countDocuments({}),
        FoodRestaurant.find({ ...restaurantMatch, status: 'pending' }).sort({ createdAt: -1 }).limit(5).select('restaurantName createdAt').lean(),
        FoodDeliveryPartner.find({ status: 'pending' }).sort({ createdAt: -1 }).limit(5).select('name createdAt').lean(),
        FoodOrder.find({ 
            ...orderMatch,
            orderStatus: { $in: PENDING_ORDER_STATUSES },
        }).sort({ createdAt: -1 }).limit(5).select('orderId createdAt').lean(),
        FoodOrder.find({ ...orderMatch, orderStatus: 'delivered' }).sort({ updatedAt: -1 }).limit(5).select('orderId updatedAt').lean(),
        FoodOrder.find({ 
            ...orderMatch,
            orderStatus: { $in: CANCELLED_ORDER_STATUSES },
        }).sort({ updatedAt: -1 }).limit(5).select('orderId updatedAt').lean(),
        zoneRestricted
            ? FoodOrder.aggregate([
                { $match: { ...orderMatch, userId: { $ne: null } } },
                { $sort: { createdAt: -1 } },
                {
                    $group: {
                        _id: '$userId',
                        createdAt: { $first: '$createdAt' }
                    }
                },
                { $sort: { createdAt: -1 } },
                { $limit: 5 },
                {
                    $lookup: {
                        from: 'food_users',
                        localField: '_id',
                        foreignField: '_id',
                        as: 'user'
                    }
                },
                { $unwind: '$user' },
                {
                    $project: {
                        _id: '$user._id',
                        name: '$user.name',
                        createdAt: 1
                    }
                }
            ])
            : FoodUser.find({}).sort({ createdAt: -1 }).limit(5).select('name createdAt').lean()
    ]);

    const liveSignals = [];
    
    (recentPendingRestaurants || []).forEach(r => {
        liveSignals.push({
            type: 'restaurant',
            title: 'New Restaurant Request',
            detail: `${r.restaurantName} is waiting for approval`,
            time: formatTimeAgo(r.createdAt),
            timestamp: r.createdAt
        });
    });

    (recentPendingDelivery || []).forEach(d => {
        liveSignals.push({
            type: 'delivery',
            title: 'New Delivery Partner',
            detail: `${d.name} requested to join`,
            time: formatTimeAgo(d.createdAt),
            timestamp: d.createdAt
        });
    });

    (recentPendingOrders || []).forEach(o => {
        liveSignals.push({
            type: 'order_pending',
            title: 'New Order Received',
            detail: `Order #${o.orderId} is pending`,
            time: formatTimeAgo(o.createdAt),
            timestamp: o.createdAt
        });
    });

    (recentDeliveredOrders || []).forEach(o => {
        liveSignals.push({
            type: 'order_delivered',
            title: 'Order Delivered',
            detail: `Order #${o.orderId} was successful`,
            time: formatTimeAgo(o.updatedAt),
            timestamp: o.updatedAt
        });
    });

    (recentCancelledOrders || []).forEach(o => {
        liveSignals.push({
            type: 'order_cancelled',
            title: 'Order Cancelled',
            detail: `Order #${o.orderId} was cancelled`,
            time: formatTimeAgo(o.updatedAt),
            timestamp: o.updatedAt
        });
    });

    (recentCustomers || []).forEach(c => {
        liveSignals.push({
            type: 'customer',
            title: 'New Customer',
            detail: `${c.name} just registered`,
            time: formatTimeAgo(c.createdAt),
            timestamp: c.createdAt
        });
    });

    // Sort by timestamp and take top 15
    liveSignals.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const finalLiveSignals = liveSignals.slice(0, 15);

    const totals = orderTotalsAgg?.[0] || {};

    const now = new Date();
    const gigPayoutsFood = zoneRestricted ? 0 : await gigPayoutTotal('food', periodRange);
    // Premium membership money (not tied to a zone, like gig payouts).
    const membershipMoney = zoneRestricted ? { revenue: 0, sold: 0, freeGiven: 0 } : await membershipTotals(periodRange);
    const monthlyMap = new Map(
        (monthlyAgg || []).map((row) => {
            const key = `${row._id?.year}-${row._id?.month}`;
            return [key, row];
        })
    );

    const monthlyData = [];
    for (let i = 11; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const year = d.getFullYear();
        const month = d.getMonth() + 1;
        const key = `${year}-${month}`;
        const row = monthlyMap.get(key);
        monthlyData.push({
            month: formatMonthShort(year, month - 1),
            orders: Number(row?.orders || 0),
            revenue: Number(row?.revenue || 0),
            commission: Number(row?.commission || 0)
        });
    }

    return {
        orders: {
            total: Number(totals.totalOrders || 0),
            byStatus: {
                delivered: Number(totals.delivered || 0),
                cancelled: Number(totals.cancelled || 0),
                pending: Number(totals.pending || 0)
            }
        },
        revenue: { total: Number(totals.revenueTotal || 0) },
        commission: { total: Number(totals.commissionTotal || 0) },
        platformFee: { total: Number(totals.platformFeeTotal || 0) },
        deliveryFee: { total: Number(totals.deliveryFeeTotal || 0) },
        gst: { total: Number(totals.gstTotal || 0) },
        // Gig extras paid to riders on Food orders come out of the admin earning (the gig payouts have no zone, so a zone view leaves them out).
        // Membership plan sales are platform income; the charges it made free are already inside the order figures.
        totalAdminEarnings: Number(totals.adminNetProfit || 0) + Number(totals.gstTotal || 0) - gigPayoutsFood + membershipMoney.revenue,
        gigPayouts: { total: gigPayoutsFood },
        membership: membershipMoney,
        deliveryProfit: Number(totals.adminNetProfit || 0) - Number(totals.commissionTotal || 0) - Number(totals.platformFeeTotal || 0),
        platformSubsidy: { total: Number(totals.platformSubsidyTotal || 0) },
        riderPayout: { total: Number(totals.riderPayoutTotal || 0) },
        restaurants: {
            total: Number(restaurantsTotal || 0),
            pendingRequests: Number(restaurantsPending || 0)
        },
        deliveryBoys: {
            total: Number(deliveryTotal || 0),
            pendingRequests: Number(deliveryPending || 0)
        },
        foods: { total: Number(foodsTotal || 0) },
        addons: { total: Number(addonsTotal || 0) },
        customers: { total: Number(customersTotal || 0) },
        orderStats: {
            pending: Number(totals.dashboardPending || 0),
            processing: Number(totals.dashboardProcessing || 0),
            completed: Number(totals.delivered || 0)
        },
        monthlyData,
        liveSignals: finalLiveSignals
    };
}

function formatTimeAgo(date) {
    if (!date) return '';
    const seconds = Math.floor((new Date() - new Date(date)) / 1000);
    let interval = seconds / 31536000;
    if (interval > 1) return Math.floor(interval) + ' years ago';
    interval = seconds / 2592000;
    if (interval > 1) return Math.floor(interval) + ' months ago';
    interval = seconds / 86400;
    if (interval > 1) return Math.floor(interval) + ' days ago';
    interval = seconds / 3600;
    if (interval > 1) return Math.floor(interval) + ' hours ago';
    interval = seconds / 60;
    if (interval > 1) return Math.floor(interval) + ' minutes ago';
    return Math.floor(seconds) + ' seconds ago';
}


export async function getTransactionReport(query = {}) {
    const { fromDate, toDate, zone, restaurant, search } = query;
    const match = {};

    if (fromDate && toDate) {
        match.createdAt = { $gte: new Date(fromDate), $lte: new Date(toDate) };
    }

    if (search) {
        const searchRegex = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), "i");
        const matchingOrders = await FoodOrder.find({ orderId: { $regex: searchRegex } })
            .select('_id')
            .lean();

        match.$or = [
            { orderReadableId: { $regex: searchRegex } },
            { orderId: { $in: matchingOrders.map((order) => order._id) } }
        ];
    }

    let restaurantIds = null;
    if (zone || restaurant) {
        const restFilter = {};
        if (zone) restFilter.zoneId = zone; // Assuming zone is an ID or we need to lookup
        if (restaurant && restaurant !== 'All restaurants') {
            const restDoc = await mongoose.model('FoodRestaurant').findOne({ restaurantName: restaurant }).lean();
            if (restDoc) restFilter._id = restDoc._id;
        }
        
        if (Object.keys(restFilter).length > 0) {
            const restaurantsList = await mongoose.model('FoodRestaurant').find(restFilter).select('_id').lean();
            restaurantIds = restaurantsList.map(r => r._id);
            match.restaurantId = { $in: restaurantIds };
        }
    }

    // Include only resolved transactions for reports (or all to match orders)
    // We will query the FoodTransaction table directly as it is the ledger
    const transactionRows = await FoodTransaction.find(match)
        .populate('orderId')
        .populate('userId', 'name')
        .populate('restaurantId', 'restaurantName')
        .sort({ createdAt: -1 })
        .lean();

    const transactions = transactionRows.map((tx) => {
        const order = tx.orderId || {};
        const pricing = order.pricing || {};
        const subtotal = Number(pricing.subtotal || 0) || 0;
        const packagingFee = Number(pricing.packagingFee || 0) || 0;
        const deliveryFee = Number(pricing.deliveryFee || 0) || 0;
        const tax = Number(pricing.tax || 0) || 0;
        const discount = Number(pricing.discount || 0) || 0;
        const total = Number(pricing.total || 0) || 0;

        // "Platform fee" should come from pricing.platformFee when available.
        // For older orders where pricing.platformFee isn't stored, derive it from the pricing equation:
        // total = subtotal + packagingFee + deliveryFee + platformFee + tax - discount
        const platformFeeDerived = Math.max(
            0,
            total - subtotal - packagingFee - deliveryFee - tax + discount
        );
        const platformFee =
            pricing.platformFee !== undefined && pricing.platformFee !== null
                ? Number(pricing.platformFee || 0) || 0
                : platformFeeDerived;
        return {
            id: tx._id,
            orderId: tx.orderReadableId || order.orderId || 'N/A',
            restaurant: tx.restaurantId?.restaurantName || 'N/A',
            customerName: tx.userId?.name || 'Guest',
            totalItemAmount: subtotal,
            itemDiscount: pricing.discount || 0,
            couponDiscount: 0, // Placeholder if you add coupon logic
            referralDiscount: 0, // Placeholder
            discountedAmount: Math.max(0, (pricing.subtotal || 0) - (pricing.discount || 0)),
            vatTax: tx.amounts?.taxAmount || pricing.tax || 0,
            deliveryCharge: pricing.deliveryFee || 0,
            platformFee,
            orderAmount: tx.amounts?.totalCustomerPaid || pricing.total || 0,
            status: tx.status,
            // COD with an advance: what was paid up front vs collected in cash (never the whole bill as cash).
            paymentType: tx.payment?.cod?.enabled ? 'COD + Advance' : (tx.payment?.method || ''),
            ...(tx.payment?.cod?.enabled
                ? {
                    codAdvance: Number(tx.payment.cod.advanceAmount || 0),
                    codRemaining: Number(tx.payment.cod.remainingAmount || 0),
                    codCashCollected: Number(tx.payment.cod.collectedAmount || 0),
                    codAdvanceRefunded: Number(tx.payment.cod.refundedAmount || 0),
                    onlineAmount: Number(tx.payment.cod.advanceAmount || 0),
                    cashAmount: Number(tx.payment.cod.collectedAmount || 0),
                }
                : {}),
        };
    });

    let completedTransaction = 0;
    let refundedTransaction = 0;
    let codAdvanceCollected = 0;
    let codCashCollected = 0;
    let codCashPending = 0;
    let adminEarning = 0;
    let restaurantEarning = 0;
    let deliverymanEarning = 0;

    for (const tx of transactionRows) {
        // Calculate Summary
        // Platform/customer/rider amounts live only on the primary tx row for multi-resto orders.
        const isPrimaryTx = tx.isPrimary !== false;
        if (tx.status === 'captured' || tx.status === 'settled' || (tx.orderId && tx.orderId.orderStatus === 'delivered')) {
            if (isPrimaryTx) {
                completedTransaction += tx.amounts?.totalCustomerPaid || 0;
                adminEarning += tx.amounts?.platformNetProfit || 0;
                deliverymanEarning += tx.amounts?.riderShare || 0;
            }
            restaurantEarning += tx.amounts?.restaurantShare || 0;
        }
        if (tx.status === 'refunded' || (tx.orderId && tx.orderId.orderStatus === 'cancelled_by_admin')) {
            // Count number of refunded transactions according to old logic or sum them
            if (isPrimaryTx) {
                // COD with an advance: only the advance was ever received, so only that can be refunded.
                refundedTransaction += tx.payment?.cod?.enabled
                    ? Number(tx.payment.cod.refundedAmount || 0)
                    : (tx.amounts?.totalCustomerPaid || 0);
            }
        }
        if (isPrimaryTx && tx.payment?.cod?.enabled && tx.payment.cod.advanceStatus !== 'refunded') {
            codAdvanceCollected += Number(tx.payment.cod.advanceAmount || 0);
            if (tx.payment.cod.collectedAt) codCashCollected += Number(tx.payment.cod.collectedAmount || 0);
            else if (tx.status === 'pending') codCashPending += Number(tx.payment.cod.remainingAmount || 0);
        }
    }

    const summary = {
        completedTransaction,
        refundedTransaction, // Returning amount instead of count for consistency, frontend might expect count though
        codAdvanceCollected,
        codCashCollected,
        codCashPending,
        adminEarning,
        restaurantEarning,
        deliverymanEarning,
    };

    return { transactions, summary };
}

export async function getRestaurantReport(query = {}) {
    const parseTimeRange = (timeLabel) => {
        const now = new Date();
        const start = new Date(now);
        const end = new Date(now);

        const value = String(timeLabel || '').trim().toLowerCase();
        if (!value || value === 'all time') return null;

        if (value === 'today') {
            start.setHours(0, 0, 0, 0);
            end.setHours(23, 59, 59, 999);
            return { $gte: start, $lte: end };
        }

        if (value === 'this week') {
            const day = start.getDay(); // 0=Sun
            const diffToMonday = day === 0 ? 6 : day - 1;
            start.setDate(start.getDate() - diffToMonday);
            start.setHours(0, 0, 0, 0);
            end.setHours(23, 59, 59, 999);
            return { $gte: start, $lte: end };
        }

        if (value === 'this month') {
            start.setDate(1);
            start.setHours(0, 0, 0, 0);
            end.setHours(23, 59, 59, 999);
            return { $gte: start, $lte: end };
        }

        if (value === 'this year') {
            start.setMonth(0, 1);
            start.setHours(0, 0, 0, 0);
            end.setHours(23, 59, 59, 999);
            return { $gte: start, $lte: end };
        }

        return null;
    };

    const formatCurrency = (value) => `\u20B9${Number(value || 0).toFixed(2)}`;

    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 1000, 1), 5000);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const restaurantFilter = {};
    const allFilter = String(query.all || '').trim().toLowerCase();
    if (allFilter === 'active') {
        restaurantFilter.status = 'approved';
    } else if (allFilter === 'inactive') {
        restaurantFilter.status = { $ne: 'approved' };
    }

    const zoneRaw = String(query.zone || '').trim();
    if (zoneRaw) {
        if (mongoose.Types.ObjectId.isValid(zoneRaw)) {
            restaurantFilter.zoneId = new mongoose.Types.ObjectId(zoneRaw);
        } else {
            const matchedZone = await FoodZone.findOne({
                $or: [{ name: zoneRaw }, { zoneName: zoneRaw }]
            })
                .select('_id')
                .lean();
            if (matchedZone?._id) {
                restaurantFilter.zoneId = matchedZone._id;
            } else {
                return { restaurants: [], total: 0, page, limit };
            }
        }
    }

    const typeRaw = String(query.type || '').trim().toLowerCase();
    if (typeRaw === 'commission') {
        const commissionRows = await FoodRestaurantCommission.find({ status: { $ne: false } })
            .select('restaurantId')
            .lean();
        const commissionRestaurantIds = commissionRows
            .map((row) => row?.restaurantId)
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
            .map((id) => new mongoose.Types.ObjectId(id));

        if (!commissionRestaurantIds.length) {
            return { restaurants: [], total: 0, page, limit };
        }
        restaurantFilter._id = { $in: commissionRestaurantIds };
    }

    const searchRaw = String(query.search || '').trim();
    if (searchRaw) {
        const escaped = searchRaw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        restaurantFilter.$or = [
            { restaurantName: { $regex: escaped, $options: 'i' } },
            { ownerName: { $regex: escaped, $options: 'i' } },
            { ownerPhone: { $regex: escaped, $options: 'i' } },
            { city: { $regex: escaped, $options: 'i' } },
            { area: { $regex: escaped, $options: 'i' } }
        ];
    }

    const [restaurantDocs, total] = await Promise.all([
        FoodRestaurant.find(restaurantFilter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .select('restaurantName profileImage rating totalRatings status zoneId')
            .populate('zoneId', 'name zoneName')
            .lean(),
        FoodRestaurant.countDocuments(restaurantFilter)
    ]);

    const restaurantIds = restaurantDocs.map((r) => r._id).filter(Boolean);
    if (!restaurantIds.length) {
        return { restaurants: [], total, page, limit };
    }

    const orderCreatedAtFilter = parseTimeRange(query.time);
    const orderMatch = {
        restaurantId: { $in: restaurantIds },
        $or: [
            { "payment.method": { $in: ["cash", "wallet"] } },
            { "payment.status": { $in: ["paid", "authorized", "captured", "settled", "refunded"] } },
        ],
    };
    if (orderCreatedAtFilter) {
        orderMatch.createdAt = orderCreatedAtFilter;
    }

    const [foodsAgg, ordersAgg] = await Promise.all([
        FoodItem.aggregate([
            {
                $match: {
                    restaurantId: { $in: restaurantIds },
                    approvalStatus: 'approved'
                }
            },
            {
                $group: {
                    _id: '$restaurantId',
                    totalFood: { $sum: 1 }
                }
            }
        ]),
        FoodOrder.aggregate([
            { $match: orderMatch },
            {
                $group: {
                    _id: '$restaurantId',
                    totalOrder: { $sum: 1 },
                    totalOrderAmount: { $sum: { $ifNull: ['$pricing.total', 0] } },
                    totalDiscountGiven: { $sum: { $ifNull: ['$pricing.discount', 0] } },
                    totalVATTAX: { $sum: { $ifNull: ['$pricing.tax', 0] } },
                    totalAdminCommissionFromPlatformProfit: { $sum: { $ifNull: ['$platformProfit', 0] } },
                    totalAdminCommissionFromPlatformFee: { $sum: { $ifNull: ['$pricing.platformFee', 0] } }
                }
            }
        ])
    ]);

    const foodMap = new Map(foodsAgg.map((x) => [String(x._id), Number(x.totalFood || 0)]));
    const orderMap = new Map(
        ordersAgg.map((x) => [
            String(x._id),
            {
                totalOrder: Number(x.totalOrder || 0),
                totalOrderAmount: Number(x.totalOrderAmount || 0),
                totalDiscountGiven: Number(x.totalDiscountGiven || 0),
                totalVATTAX: Number(x.totalVATTAX || 0),
                totalAdminCommission:
                    Number(x.totalAdminCommissionFromPlatformProfit || 0) > 0
                        ? Number(x.totalAdminCommissionFromPlatformProfit || 0)
                        : Number(x.totalAdminCommissionFromPlatformFee || 0)
            }
        ])
    );

    const restaurants = restaurantDocs.map((restaurant, index) => {
        const key = String(restaurant._id);
        const counts = orderMap.get(key) || {
            totalOrder: 0,
            totalOrderAmount: 0,
            totalDiscountGiven: 0,
            totalVATTAX: 0,
            totalAdminCommission: 0
        };

        return {
            _id: restaurant._id,
            sl: skip + index + 1,
            icon: restaurant.profileImage || '',
            restaurantName: restaurant.restaurantName || '',
            totalFood: foodMap.get(key) || 0,
            totalOrder: counts.totalOrder,
            totalOrderAmount: formatCurrency(counts.totalOrderAmount),
            totalDiscountGiven: formatCurrency(counts.totalDiscountGiven),
            totalAdminCommission: formatCurrency(counts.totalAdminCommission),
            totalVATTAX: formatCurrency(counts.totalVATTAX),
            averageRatings: Number(restaurant.rating || 0),
            reviews: Number(restaurant.totalRatings || 0),
            status: restaurant.status || 'pending',
            zoneName: restaurant.zoneId?.name || restaurant.zoneId?.zoneName || ''
        };
    });

    return { restaurants, total, page, limit };
}

export async function getTaxReport(query = {}) {
    const { fromDate, toDate, search } = query;
    const match = {
        orderStatus: 'delivered' // Typically tax is reported on delivered/completed orders
    };

    if (fromDate && toDate) {
        match.createdAt = { $gte: new Date(fromDate), $lte: new Date(toDate) };
    }

    if (search) {
        // Search by order ID if provided
        match.orderId = { $regex: String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    }

    // Aggregate tax by income source (Restaurants, Delivery, Platform)
    // For now, we'll group by Restaurant as the primary income source
    const taxData = await FoodOrder.aggregate([
        { $match: match },
        {
            $group: {
                _id: '$restaurantId',
                totalIncome: { $sum: { $ifNull: ['$pricing.total', 0] } },
                totalTax: { $sum: { $ifNull: ['$pricing.tax', 0] } },
                orderCount: { $sum: 1 }
            }
        },
        {
            $lookup: {
                from: 'food_restaurants',
                localField: '_id',
                foreignField: '_id',
                as: 'restaurant'
            }
        },
        { $unwind: { path: '$restaurant', preserveNullAndEmptyArrays: true } },
        {
            $project: {
                incomeSource: { $ifNull: ['$restaurant.restaurantName', 'Unknown Restaurant'] },
                totalIncome: 1,
                totalTax: 1,
                orderCount: 1
            }
        },
        { $sort: { totalTax: -1 } }
    ]);

    const stats = {
        totalIncome: 0,
        totalTax: 0
    };

    const reports = taxData.map((item, index) => {
        stats.totalIncome += item.totalIncome;
        stats.totalTax += item.totalTax;
        return {
            sl: index + 1,
            id: item._id,
            incomeSource: item.incomeSource,
            totalIncome: `\u20B9${item.totalIncome.toFixed(2)}`,
            totalTax: `\u20B9${item.totalTax.toFixed(2)}`,
            orderCount: item.orderCount
        };
    });

    return {
        reports,
        stats: {
            totalIncome: `\u20B9${stats.totalIncome.toFixed(2)}`,
            totalTax: `\u20B9${stats.totalTax.toFixed(2)}`
        }
    };
}

export async function getTaxReportDetail(restaurantId, query = {}) {
    if (!restaurantId || !mongoose.Types.ObjectId.isValid(restaurantId)) {
        throw new ValidationError('Invalid restaurant ID');
    }

    const { fromDate, toDate } = query;
    const match = {
        restaurantId: new mongoose.Types.ObjectId(restaurantId),
        orderStatus: 'delivered'
    };

    if (fromDate && toDate) {
        match.createdAt = { $gte: new Date(fromDate), $lte: new Date(toDate) };
    }

    const orders = await FoodOrder.find(match)
        .select('orderId pricing createdAt orderStatus')
        .sort({ createdAt: -1 })
        .lean();

    const restaurant = await FoodRestaurant.findById(restaurantId).select('restaurantName').lean();

    return {
        restaurantName: restaurant?.restaurantName || 'Unknown Restaurant',
        orders: orders.map(o => ({
            id: o._id,
            orderId: o.orderId,
            totalAmount: `\u20B9${(o.pricing?.total || 0).toFixed(2)}`,
            taxAmount: `\u20B9${(o.pricing?.tax || 0).toFixed(2)}`,
            date: o.createdAt
        }))
    };
}

// ----- Customers / Users (admin) -----
import { customerCity } from '../../../../utils/customerCity.js';
import { SPEED_MODES, normalizeDeliveryPricing } from '../../../../utils/deliverySlabPricing.js';

export async function getCustomers(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 30, 1), 100);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const filter = { role: 'USER' };

    if (query.status) {
        if (String(query.status) === 'active') filter.isActive = true;
        if (String(query.status) === 'inactive') filter.isActive = false;
    }

    if (query.codStatus) {
        if (String(query.codStatus) === 'enabled') filter.isCodEnabled = true;
        if (String(query.codStatus) === 'disabled') filter.isCodEnabled = false;
    }

    if (query.joiningDate && String(query.joiningDate).trim()) {
        const d = new Date(String(query.joiningDate));
        if (!Number.isNaN(d.getTime())) {
            const start = new Date(d);
            start.setHours(0, 0, 0, 0);
            const end = new Date(d);
            end.setHours(23, 59, 59, 999);
            filter.createdAt = { $gte: start, $lte: end };
        }
    }

    if (query.orderDate && String(query.orderDate).trim()) {
        const d = new Date(String(query.orderDate));
        if (!Number.isNaN(d.getTime())) {
            const start = new Date(d);
            start.setHours(0, 0, 0, 0);
            const end = new Date(d);
            end.setHours(23, 59, 59, 999);
            const orderedUserIds = await FoodOrder.distinct('userId', {
                createdAt: { $gte: start, $lte: end },
                userId: { $ne: null }
            });
            filter._id = { $in: orderedUserIds };
        }
    }

    if (query.search && String(query.search).trim()) {
        const raw = String(query.search).trim().slice(0, 80);
        const term = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [
            { name: { $regex: term, $options: 'i' } },
            { email: { $regex: term, $options: 'i' } },
            { phone: { $regex: term, $options: 'i' } }
        ];
    }

    // Customers whose saved address / last location is inside the chosen zone
    const zoneUsers = await userZoneFilterFromQuery(query.zoneId, FoodZone);
    if (zoneUsers) filter.$and = [...(filter.$and || []), zoneUsers];

    const sanitizeUrl = (s) => {
        if (!s) return '';
        const str = String(s).trim();
        return str.replace(/^`+|`+$/g, '').trim();
    };

    const mapCustomer = (u, stats = { totalOrder: 0, totalOrderAmount: 0 }) => ({
        id: u._id,
        _id: u._id,
        name: u.name || 'Unnamed',
        email: u.email || '',
        phone: u.phone || '',
        profileImage: sanitizeUrl(u.profileImage || ''),
        city: customerCity(u.addresses),
        countryCode: u.countryCode || '+91',
        status: u.isActive !== false,
        isActive: u.isActive !== false,
        isCodEnabled: u.isCodEnabled !== false,
        isVerified: u.isVerified === true,
        totalOrder: Number(stats.totalOrder || 0),
        totalOrderAmount: Number(stats.totalOrderAmount || 0),
        joiningDate: u.createdAt,
        createdAt: u.createdAt
    });

    const sortBy = String(query.sortBy || '').trim();
    const needsOrderSort = sortBy === 'orders-asc' || sortBy === 'orders-desc';

    let docs = [];
    let total = 0;

    if (needsOrderSort) {
        const orderSortDir = sortBy === 'orders-asc' ? 1 : -1;
        const [aggResult] = await FoodUser.aggregate([
            { $match: filter },
            {
                $lookup: {
                    from: 'food_orders',
                    let: { uid: '$_id' },
                    pipeline: [
                        { $match: { $expr: { $eq: ['$userId', '$$uid'] } } },
                        {
                            $group: {
                                _id: null,
                                totalOrder: { $sum: 1 },
                                totalOrderAmount: { $sum: { $ifNull: ['$pricing.total', 0] } }
                            }
                        }
                    ],
                    as: '_orderStats'
                }
            },
            {
                $addFields: {
                    totalOrder: { $ifNull: [{ $arrayElemAt: ['$_orderStats.totalOrder', 0] }, 0] },
                    totalOrderAmount: { $ifNull: [{ $arrayElemAt: ['$_orderStats.totalOrderAmount', 0] }, 0] }
                }
            },
            { $project: { _orderStats: 0 } },
            {
                $facet: {
                    items: [
                        { $sort: { totalOrder: orderSortDir, createdAt: -1 } },
                        { $skip: skip },
                        { $limit: limit },
                        {
                            $project: {
                                name: 1,
                                email: 1,
                                phone: 1,
                                countryCode: 1,
                                isVerified: 1,
                                isActive: 1,
                                isCodEnabled: 1,
                                createdAt: 1,
                                profileImage: 1,
                                'addresses.city': 1,
                                'addresses.isDefault': 1,
                                totalOrder: 1,
                                totalOrderAmount: 1
                            }
                        }
                    ],
                    meta: [{ $count: 'total' }]
                }
            }
        ]);
        docs = aggResult?.items || [];
        total = Number(aggResult?.meta?.[0]?.total || 0);

        const customers = docs.map((u) =>
            mapCustomer(u, {
                totalOrder: u.totalOrder,
                totalOrderAmount: u.totalOrderAmount
            })
        );
        const totalPages = total > 0 ? Math.ceil(total / limit) : 0;
        const stats = await getCustomerOverviewStats();
        return { customers, total, page, limit, totalPages, stats };
    }

    const sort = {};
    if (sortBy === 'name-asc') sort.name = 1;
    else if (sortBy === 'name-desc') sort.name = -1;
    else if (sortBy === 'joined-asc') sort.createdAt = 1;
    else sort.createdAt = -1;

    const listResult = await Promise.all([
        FoodUser.find(filter)
            .sort(sort)
            .skip(skip)
            .limit(limit)
            .select('name email phone countryCode isVerified isActive isCodEnabled createdAt profileImage addresses.city addresses.isDefault')
            .lean(),
        FoodUser.countDocuments(filter)
    ]);
    docs = listResult[0];
    total = listResult[1];

    const userIds = docs.map((u) => u._id).filter(Boolean);
    const orderStats = userIds.length > 0
        ? await FoodOrder.aggregate([
            { $match: { userId: { $in: userIds } } },
            {
                $group: {
                    _id: '$userId',
                    totalOrder: { $sum: 1 },
                    totalOrderAmount: { $sum: { $ifNull: ['$pricing.total', 0] } }
                }
            }
        ])
        : [];

    const orderStatsMap = new Map(
        orderStats.map((x) => [
            String(x._id),
            {
                totalOrder: Number(x.totalOrder || 0),
                totalOrderAmount: Number(x.totalOrderAmount || 0)
            }
        ])
    );

    const customers = docs.map((u) =>
        mapCustomer(u, orderStatsMap.get(String(u._id)) || { totalOrder: 0, totalOrderAmount: 0 })
    );

    const totalPages = total > 0 ? Math.ceil(total / limit) : 0;
    const stats = await getCustomerOverviewStats();
    return { customers, total, page, limit, totalPages, stats };
}

export async function getCustomerById(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const u = await FoodUser.findById(id).select('-__v').lean();
    if (!u) return null;
    const customerObjectId = new mongoose.Types.ObjectId(id);
    const [orderStats, recentOrders] = await Promise.all([
        FoodOrder.aggregate([
            { $match: { userId: customerObjectId } },
            {
                $group: {
                    _id: '$userId',
                    totalOrders: { $sum: 1 },
                    totalOrderAmount: { $sum: { $ifNull: ['$pricing.total', 0] } }
                }
            }
        ]),
        FoodOrder.find({ userId: customerObjectId })
            .sort({ createdAt: -1 })
            .limit(5)
            .select('orderId order_id restaurantName status pricing.total createdAt')
            .lean()
    ]);
    const stats = orderStats?.[0] || {};
    const sanitizeUrl = (s) => {
        if (!s) return '';
        const str = String(s).trim();
        return str.replace(/^`+|`+$/g, '').trim();
    };
    return {
        id: u._id,
        _id: u._id,
        name: u.name || 'Unnamed',
        email: u.email || '',
        phone: u.phone || '',
        phoneVerified: u.isVerified === true,
        profileImage: sanitizeUrl(u.profileImage || ''),
        city: customerCity(u.addresses),
        countryCode: u.countryCode || '+91',
        status: u.isActive !== false,
        isActive: u.isActive !== false,
        isCodEnabled: u.isCodEnabled !== false,
        isVerified: u.isVerified === true,
        gender: u.gender || '',
        dateOfBirth: u.dateOfBirth || null,
        addresses: Array.isArray(u.addresses) ? u.addresses : [],
        totalOrders: Number(stats.totalOrders || 0),
        totalOrder: Number(stats.totalOrders || 0),
        totalOrderAmount: Number(stats.totalOrderAmount || 0),
        joiningDate: u.createdAt,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
        orders: (recentOrders || []).map((o) => ({
            orderId: o.orderId || o.order_id || String(o._id),
            restaurantName: o.restaurantName || '—',
            status: o.status || '',
            total: Number(o?.pricing?.total || 0),
            createdAt: o.createdAt
        }))
    };
}

export async function updateCustomerStatus(id, isActive) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const updatedDoc = await FoodUser.findByIdAndUpdate(
        id,
        { $set: { isActive: Boolean(isActive) } },
        { new: true, select: '_id isActive' }
    );
    if (!updatedDoc) return null;
    if (updatedDoc.isActive === false) {
        await FoodRefreshToken.deleteMany({ userId: updatedDoc._id });
    }
    return true;
}

async function getCustomerOverviewStats() {
    const base = { role: 'USER' };
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [total, active, inactive, newToday, codEnabled] = await Promise.all([
        FoodUser.countDocuments(base),
        FoodUser.countDocuments({ ...base, isActive: { $ne: false } }),
        FoodUser.countDocuments({ ...base, isActive: false }),
        FoodUser.countDocuments({ ...base, createdAt: { $gte: startOfDay } }),
        FoodUser.countDocuments({ ...base, isCodEnabled: { $ne: false } })
    ]);
    return {
        total: Number(total || 0),
        active: Number(active || 0),
        inactive: Number(inactive || 0),
        newToday: Number(newToday || 0),
        codEnabled: Number(codEnabled || 0)
    };
}

export async function getSupportTickets(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 1000);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;
    const source = String(query.source || 'all').toLowerCase();
    const search = String(query.search || '').trim();

    const userFilter = {};
    const restaurantFilter = {};
    if (query.status && ['open', 'in-progress', 'resolved'].includes(String(query.status))) {
        userFilter.status = String(query.status);
        restaurantFilter.status = String(query.status);
    }
    if (query.type && ['order', 'restaurant', 'other'].includes(String(query.type))) {
        userFilter.type = String(query.type);
    }
    if (query.category && ['orders', 'payments', 'menu', 'restaurant', 'technical', 'other'].includes(String(query.category))) {
        restaurantFilter.category = String(query.category);
    }

    const userSearchOr = [];
    const restaurantSearchOr = [];
    if (search) {
        const searchRegex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        userSearchOr.push(
            { issueType: searchRegex },
            { description: searchRegex }
        );
        restaurantSearchOr.push(
            { issueType: searchRegex },
            { subject: searchRegex },
            { description: searchRegex },
            { orderRef: searchRegex }
        );
        const [restaurantIds, userIds, orderIds] = await Promise.all([
            FoodRestaurant.find({ restaurantName: searchRegex }).select('_id').lean(),
            FoodUser.find({ name: searchRegex }).select('_id').lean(),
            FoodOrder.find({ orderId: searchRegex }).select('_id').lean()
        ]);
        if (restaurantIds.length) {
            const ids = restaurantIds.map((r) => r._id);
            userSearchOr.push({ restaurantId: { $in: ids } });
            restaurantSearchOr.push({ restaurantId: { $in: ids } });
        }
        if (userIds.length) {
            userSearchOr.push({ userId: { $in: userIds.map((u) => u._id) } });
        }
        if (orderIds.length) {
            userSearchOr.push({ orderId: { $in: orderIds.map((o) => o._id) } });
        }
    }
    if (userSearchOr.length) userFilter.$or = userSearchOr;
    if (restaurantSearchOr.length) restaurantFilter.$or = restaurantSearchOr;

    const shouldFetchUser = source === 'all' || source === 'user';
    const shouldFetchRestaurant = source === 'all' || source === 'restaurant';

    const [userList, userTotal, restaurantList, restaurantTotal] = await Promise.all([
        shouldFetchUser
            ? FoodSupportTicket.find(userFilter)
                  .sort({ createdAt: -1 })
                  .skip(source === 'all' ? 0 : skip)
                  .limit(source === 'all' ? limit * page : limit)
                  .populate('userId', 'name phone email')
                  .populate('restaurantId', 'restaurantName city area')
                  .populate({
                      path: 'orderId',
                      select: 'restaurantId',
                      populate: { path: 'restaurantId', select: 'restaurantName city area' }
                  })
                  .lean()
            : Promise.resolve([]),
        shouldFetchUser ? FoodSupportTicket.countDocuments(userFilter) : Promise.resolve(0),
        shouldFetchRestaurant
            ? FoodRestaurantSupportTicket.find(restaurantFilter)
                  .sort({ createdAt: -1 })
                  .skip(source === 'all' ? 0 : skip)
                  .limit(source === 'all' ? limit * page : limit)
                  .populate('restaurantId', 'restaurantName city area')
                  .lean()
            : Promise.resolve([]),
        shouldFetchRestaurant ? FoodRestaurantSupportTicket.countDocuments(restaurantFilter) : Promise.resolve(0)
    ]);

    const mappedUserTickets = userList.map((t) => {
        const user =
            t.userId && typeof t.userId === 'object' && t.userId !== null
                ? {
                      _id: t.userId._id,
                      name: t.userId.name || '',
                      phone: t.userId.phone || '',
                      email: t.userId.email || ''
                  }
                : null;
        const userId =
            t.userId && typeof t.userId === 'object' && t.userId !== null ? String(t.userId._id) : String(t.userId);

        let restaurantDoc = null;
        if (t.restaurantId && typeof t.restaurantId === 'object' && t.restaurantId !== null) {
            restaurantDoc = t.restaurantId;
        } else if (t.orderId && typeof t.orderId === 'object' && t.orderId !== null) {
            const rid = t.orderId.restaurantId;
            if (rid && typeof rid === 'object' && rid !== null) {
                restaurantDoc = rid;
            }
        }

        const restaurant =
            restaurantDoc && typeof restaurantDoc === 'object'
                ? {
                      _id: restaurantDoc._id,
                      name: restaurantDoc.restaurantName || '',
                      city: restaurantDoc.city || '',
                      area: restaurantDoc.area || ''
                  }
                : null;

        const restaurantId =
            restaurant && restaurant._id
                ? String(restaurant._id)
                : t.restaurantId
                ? String(t.restaurantId)
                : t.orderId && typeof t.orderId === 'object' && t.orderId !== null && t.orderId.restaurantId
                ? String(t.orderId.restaurantId)
                : null;

        const restaurantName = restaurant ? restaurant.name : '';

        return {
            _id: t._id,
            source: 'user',
            userId,
            type: t.type,
            orderId: t.orderId || null,
            restaurantId,
            issueType: t.issueType,
            description: t.description,
            status: t.status,
            adminResponse: t.adminResponse,
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
            user,
            restaurant,
            restaurantName
        };
    });

    const mappedRestaurantTickets = restaurantList.map((t) => {
        const restaurant =
            t.restaurantId && typeof t.restaurantId === 'object'
                ? {
                      _id: t.restaurantId._id,
                      name: t.restaurantId.restaurantName || '',
                      city: t.restaurantId.city || '',
                      area: t.restaurantId.area || ''
                  }
                : null;
        const restaurantId =
            restaurant && restaurant._id ? String(restaurant._id) : t.restaurantId ? String(t.restaurantId) : null;
        return {
            _id: t._id,
            source: 'restaurant',
            userId: null,
            type: 'restaurant-support',
            category: t.category || 'other',
            orderId: null,
            orderRef: t.orderRef || '',
            restaurantId,
            issueType: t.issueType,
            subject: t.subject || '',
            description: t.description,
            priority: t.priority || 'medium',
            status: t.status,
            adminResponse: t.adminResponse,
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
            user: null,
            restaurant,
            restaurantName: restaurant ? restaurant.name : ''
        };
    });

    let tickets = [];
    let total = 0;
    if (source === 'user') {
        tickets = mappedUserTickets;
        total = userTotal;
    } else if (source === 'restaurant') {
        tickets = mappedRestaurantTickets;
        total = restaurantTotal;
    } else {
        const merged = [...mappedUserTickets, ...mappedRestaurantTickets].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        tickets = merged.slice(skip, skip + limit);
        total = userTotal + restaurantTotal;
    }

    return { tickets, total, page, limit };
}

export async function updateSupportTicket(id, body = {}) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const source = String(body.source || 'user').toLowerCase();
    const set = {};
    if (body.status && ['open', 'in-progress', 'resolved'].includes(String(body.status))) {
        set.status = String(body.status);
    }
    if (typeof body.adminResponse === 'string') {
        set.adminResponse = body.adminResponse;
    }
    if (!Object.keys(set).length) return null;
    const model = source === 'restaurant' ? FoodRestaurantSupportTicket : FoodSupportTicket;
    const updated = await model.findByIdAndUpdate(id, { $set: set }, { new: true }).lean();
    return updated || null;
}

// ----- Restaurant Commission (admin) -----
const formatDisplayRestaurantId = (mongoId) => {
    if (!mongoId) return '';
    const s = String(mongoId);
    return `REST${s.slice(-6).padStart(6, '0')}`;
};

export async function getRestaurantCommissions() {
    const list = await FoodRestaurantCommission.find({})
        .sort({ createdAt: -1 })
        .populate({ path: 'restaurantId', select: 'restaurantName' })
        .lean();

    const commissions = list.map((c, index) => {
        const mongoId = c.restaurantId?._id
            ? String(c.restaurantId._id)
            : String(c.restaurantId || '');
        const displayId = formatDisplayRestaurantId(mongoId);
        return {
            _id: c._id,
            sl: index + 1,
            restaurantMongoId: mongoId,
            restaurantId: displayId,
            restaurantName: c.restaurantId?.restaurantName || '',
            restaurant: c.restaurantId?._id
                ? {
                    _id: c.restaurantId._id,
                    name: c.restaurantId.restaurantName,
                    restaurantId: displayId,
                }
                : null,
            defaultCommission: c.defaultCommission || { type: 'percentage', value: 0 },
            notes: c.notes || '',
            status: c.status !== false,
        };
    });

    return { commissions };
}

export async function getRestaurantCommissionBootstrap() {
    const [commissionsData, restaurantsData] = await Promise.all([
        getRestaurantCommissions(),
        getRestaurants({ status: 'approved', limit: 1000, page: 1 })
    ]);

    const commissionByRestaurantId = new Set(
        (commissionsData.commissions || []).map((c) =>
            String(c.restaurantMongoId || c.restaurant?._id || ''),
        ),
    );

    const restaurants = (restaurantsData.restaurants || []).map((r) => ({
        _id: r._id,
        name: r.restaurantName || r.name || '',
        restaurantId: r._id ? formatDisplayRestaurantId(r._id) : '',
        ownerName: r.ownerName || '',
        hasCommissionSetup: commissionByRestaurantId.has(String(r._id))
    }));

    return { commissions: commissionsData.commissions || [], restaurants };
}

export async function getRestaurantCommissionById(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodRestaurantCommission.findById(id)
        .populate({ path: 'restaurantId', select: 'restaurantName' })
        .lean();
    if (!doc) return null;
    const mongoId = doc.restaurantId?._id
        ? String(doc.restaurantId._id)
        : String(doc.restaurantId || '');
    const displayId = formatDisplayRestaurantId(mongoId);
    return {
        _id: doc._id,
        restaurantMongoId: mongoId,
        restaurantId: displayId,
        restaurant: doc.restaurantId?._id
            ? {
                _id: doc.restaurantId._id,
                name: doc.restaurantId.restaurantName,
                restaurantId: displayId,
            }
            : null,
        restaurantName: doc.restaurantId?.restaurantName || '',
        defaultCommission: doc.defaultCommission || { type: 'percentage', value: 0 },
        notes: doc.notes || '',
        status: doc.status !== false
    };
}

export async function createRestaurantCommission(body) {
    const exists = await FoodRestaurantCommission.findOne({ restaurantId: body.restaurantId }).lean();
    if (exists) {
        throw new ValidationError('Commission already exists for this restaurant');
    }
    const created = await FoodRestaurantCommission.create({
        restaurantId: body.restaurantId,
        defaultCommission: body.defaultCommission,
        notes: body.notes || '',
        status: true
    });
    return created.toObject();
}

export async function updateRestaurantCommission(id, body) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const updated = await FoodRestaurantCommission.findByIdAndUpdate(
        id,
        { $set: { defaultCommission: body.defaultCommission, notes: body.notes || '' } },
        { new: true }
    ).lean();
    return updated;
}

export async function deleteRestaurantCommission(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const deleted = await FoodRestaurantCommission.findByIdAndDelete(id).lean();
    return deleted ? { id } : null;
}

export async function toggleRestaurantCommissionStatus(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodRestaurantCommission.findById(id);
    if (!doc) return null;
    doc.status = !Boolean(doc.status);
    await doc.save();
    return doc.toObject();
}

// ----- Delivery Boy Commission Rule (admin) -----
export async function getDeliveryCommissionRules() {
    const list = await FoodDeliveryCommissionRule.find({}).sort({ createdAt: -1 }).lean();
    const commissions = list.map((r, index) => ({
        _id: r._id,
        sl: index + 1,
        name: r.name || '',
        minDistance: r.minDistance,
        maxDistance: r.maxDistance ?? null,
        userCharge: r.userCharge ?? r.basePayout ?? 0,
        deliveryBoyFee: r.deliveryBoyFee ?? r.basePayout ?? 0,
        // Legacy aliases for older admin clients
        commissionPerKm: 0,
        basePayout: r.userCharge ?? r.basePayout ?? 0,
        status: r.status !== false
    }));
    return { commissions };
}

function validateCommissionRuleSet(rules) {
    // 1. Filter active rules
    const active = (rules || []).filter((r) => r && r.status !== false);
    
    // 2. Base slab check (minDistance = 0)
    const baseRules = active.filter((r) => Number(r.minDistance || 0) === 0);
    if (baseRules.length === 0) {
        throw new ValidationError('A base slab with minDistance = 0 is required');
    }
    if (baseRules.length > 1) {
        throw new ValidationError('Only one base slab (minDistance = 0) is allowed. Please update the existing one instead.');
    }

    // 3. Sort rules by distance
    const sorted = [...active].sort((a, b) => Number(a.minDistance || 0) - Number(b.minDistance || 0));

    // 4. Overlap & Sequence check
    for (let i = 0; i < sorted.length; i += 1) {
        const current = sorted[i];
        const min = Number(current.minDistance || 0);
        const max = current.maxDistance == null ? null : Number(current.maxDistance);

        if (max != null && max <= min) {
            throw new ValidationError(`Rule ${current.name || i+1}: maxDistance (${max}) must be greater than minDistance (${min})`);
        }

        if (i > 0) {
            const prev = sorted[i - 1];
            const prevMin = Number(prev.minDistance || 0);
            const prevMax = prev.maxDistance == null ? null : Number(prev.maxDistance);
            const effectivePrevMax = prevMax == null ? Infinity : prevMax;

            // Check if this min matches previous min
            if (min === prevMin) {
                throw new ValidationError(`Duplicate rule found for distance ${min} km. Please edit the existing rule instead.`);
            }

            // Check for overlap
            if (min < effectivePrevMax) {
                throw new ValidationError(`Rule overlap detected: The slab starting at ${min} km starts before the previous slab ends (at ${effectivePrevMax} km).`);
            }
        }
    }
}


export async function createDeliveryCommissionRule(body) {
    const existing = await FoodDeliveryCommissionRule.find({}).lean();
    const candidate = [
        ...existing,
        {
            minDistance: body.minDistance,
            maxDistance: body.maxDistance ?? null,
            userCharge: body.userCharge,
            deliveryBoyFee: body.deliveryBoyFee,
            status: body.status ?? true
        }
    ];
    validateCommissionRuleSet(candidate);
    const created = await FoodDeliveryCommissionRule.create({
        name: body.name || '',
        minDistance: body.minDistance,
        maxDistance: body.maxDistance ?? null,
        userCharge: body.userCharge,
        deliveryBoyFee: body.deliveryBoyFee,
        commissionPerKm: 0,
        basePayout: body.userCharge,
        status: body.status ?? true
    });
    return created.toObject();
}

export async function updateDeliveryCommissionRule(id, body) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const existing = await FoodDeliveryCommissionRule.find({}).lean();
    const candidate = existing.map((r) =>
        String(r._id) === String(id)
            ? {
                  ...r,
                  minDistance: body.minDistance,
                  maxDistance: body.maxDistance ?? null,
                  userCharge: body.userCharge,
                  deliveryBoyFee: body.deliveryBoyFee,
                  status: r.status !== false
              }
            : r
    );
    validateCommissionRuleSet(candidate);
    const updated = await FoodDeliveryCommissionRule.findByIdAndUpdate(
        id,
        {
            $set: {
                name: body.name || '',
                minDistance: body.minDistance,
                maxDistance: body.maxDistance ?? null,
                userCharge: body.userCharge,
                deliveryBoyFee: body.deliveryBoyFee,
                commissionPerKm: 0,
                basePayout: body.userCharge
            }
        },
        { new: true }
    ).lean();
    return updated;
}

export async function deleteDeliveryCommissionRule(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const deleted = await FoodDeliveryCommissionRule.findByIdAndDelete(id).lean();
    return deleted ? { id } : null;
}

export async function toggleDeliveryCommissionRuleStatus(id, status) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const updated = await FoodDeliveryCommissionRule.findByIdAndUpdate(
        id,
        { $set: { status: Boolean(status) } },
        { new: true }
    ).lean();
    return updated;
}

// ----- Peak Hour Rules (admin) -----
export async function getPeakHourRules() {
    const list = await FoodPeakHourRule.find({}).sort({ sortOrder: 1, createdAt: -1 }).lean();
    const rules = list.map((r, index) => ({ ...r, sl: index + 1 }));
    return { rules };
}

export async function createPeakHourRule(body) {
    const count = await FoodPeakHourRule.countDocuments({});
    const created = await FoodPeakHourRule.create({
        name: body.name || '',
        dateMode: body.dateMode || 'recurring',
        days: body.days || [],
        startDate: body.startDate ?? null,
        endDate: body.endDate ?? null,
        startTime: body.startTime,
        endTime: body.endTime,
        charge: body.charge,
        status: body.status ?? true,
        sortOrder: count,
    });
    return created.toObject();
}

export async function updatePeakHourRule(id, body) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const updated = await FoodPeakHourRule.findByIdAndUpdate(
        id,
        {
            $set: {
                name: body.name || '',
                dateMode: body.dateMode || 'recurring',
                days: body.days || [],
                startDate: body.startDate ?? null,
                endDate: body.endDate ?? null,
                startTime: body.startTime,
                endTime: body.endTime,
                charge: body.charge,
            },
        },
        { new: true }
    ).lean();
    return updated;
}

export async function deletePeakHourRule(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const deleted = await FoodPeakHourRule.findByIdAndDelete(id).lean();
    return deleted ? { id } : null;
}

export async function togglePeakHourRuleStatus(id, status) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const updated = await FoodPeakHourRule.findByIdAndUpdate(
        id,
        { $set: { status: Boolean(status) } },
        { new: true }
    ).lean();
    return updated;
}

/** Customer-facing: the single peak-hour surcharge live right now, or null. */
export async function getActivePeakHourSurchargePublic() {
    const surcharge = await resolveActivePeakHourSurcharge();
    return { surcharge };
}

// ----- Fee Settings (admin) -----
export async function getFeeSettings() {
    const doc = await FoodFeeSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
    // If not configured yet, return null so UI does not show defaults automatically.
    return { feeSettings: doc || null };
}

export async function getPublicFeeSettings() {
    const doc = await FoodFeeSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
    return {
        feeSettings: doc ? {
            deliveryFee: doc.deliveryFee,
            deliveryFeeRanges: doc.deliveryFeeRanges || [],
            freeDeliveryThreshold: doc.freeDeliveryThreshold,
            platformFee: doc.platformFee,
            packagingFee: doc.packagingFee,
            gstRate: doc.gstRate,
            deliveryGstRate: doc.deliveryGstRate,
            platformFeeGstRate: doc.platformFeeGstRate,
            packagingGstRate: doc.packagingGstRate,
            tipsEnabled: Boolean(doc.tipsEnabled),
            tipPresets: Array.isArray(doc.tipPresets) ? doc.tipPresets : [],
            tipMaxAmount: doc.tipMaxAmount ?? null,
        } : null,
    };
}

export async function getTipsConfig() {
    const doc = await FoodFeeSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
    return {
        tipsEnabled: Boolean(doc?.tipsEnabled),
        presets: Array.isArray(doc?.tipPresets) ? doc.tipPresets : [],
        maxAmount: doc?.tipMaxAmount ?? null,
    };
}

export async function getPublicCheckoutSettings() {
    const settings = await getDeliveryBoySettings();
    const rawDistance = Number(settings.multiOrderMaxDistance);
    const multiOrderMaxDistance = Number.isFinite(rawDistance) && rawDistance > 0
        ? Math.min(5, Math.max(2, rawDistance))
        : 5;
    return {
        // Default ON: multi-restaurant carts are allowed unless explicitly disabled
        multiOrderEnabled: settings.multiOrderEnabled !== false,
        multiOrderMaxDistance,
        multiOrderAdditionalCharge: Number(settings.multiOrderAdditionalCharge) || 0,
        splitOrderEnabled: settings.splitOrderEnabled !== false,
        splitOrderThreshold: Number(settings.splitOrderThreshold) || 20,
        packagingFee: undefined,
    };
}

export async function upsertFeeSettings(body) {
    // Single active doc pattern: keep only one active record.
    const existing = await FoodFeeSettings.findOne({ isActive: true }).sort({ createdAt: -1 });
    if (existing) {
        const $set = {};
        const $unset = {};

        if (body.deliveryFee === null) $unset.deliveryFee = 1;
        else if (body.deliveryFee !== undefined) $set.deliveryFee = body.deliveryFee;

        if (body.deliveryFeeRanges !== undefined) $set.deliveryFeeRanges = body.deliveryFeeRanges;

        if (body.freeDeliveryThreshold === null) $unset.freeDeliveryThreshold = 1;
        else if (body.freeDeliveryThreshold !== undefined) $set.freeDeliveryThreshold = body.freeDeliveryThreshold;

        if (body.platformFee === null) $unset.platformFee = 1;
        else if (body.platformFee !== undefined) $set.platformFee = body.platformFee;

        if (body.packagingFee === null) $unset.packagingFee = 1;
        else if (body.packagingFee !== undefined) $set.packagingFee = body.packagingFee;

        if (body.gstRate === null) $unset.gstRate = 1;
        else if (body.gstRate !== undefined) $set.gstRate = body.gstRate;

        for (const k of ['deliveryGstRate', 'platformFeeGstRate', 'packagingGstRate']) {
            if (body[k] === null) $unset[k] = 1;
            else if (body[k] !== undefined) $set[k] = body[k];
        }

        if (body.tipsEnabled !== undefined) $set.tipsEnabled = body.tipsEnabled;
        if (body.tipPresets !== undefined) $set.tipPresets = body.tipPresets;
        if (body.tipMaxAmount === null) $unset.tipMaxAmount = 1;
        else if (body.tipMaxAmount !== undefined) $set.tipMaxAmount = body.tipMaxAmount;

        if (body.isActive !== undefined) $set.isActive = body.isActive;

        const update = {};
        if (Object.keys($set).length) update.$set = $set;
        if (Object.keys($unset).length) update.$unset = $unset;
        if (!Object.keys(update).length) return existing.toObject();

        const updated = await FoodFeeSettings.findByIdAndUpdate(existing._id, update, { new: true }).lean();
        return updated;
    }

    const payload = {
        deliveryFeeRanges: body.deliveryFeeRanges ?? [],
        isActive: body.isActive !== false
    };
    if (body.deliveryFee !== undefined && body.deliveryFee !== null) payload.deliveryFee = body.deliveryFee;
    if (body.freeDeliveryThreshold !== undefined && body.freeDeliveryThreshold !== null) payload.freeDeliveryThreshold = body.freeDeliveryThreshold;
    if (body.platformFee !== undefined && body.platformFee !== null) payload.platformFee = body.platformFee;
    if (body.packagingFee !== undefined && body.packagingFee !== null) payload.packagingFee = body.packagingFee;
    if (body.gstRate !== undefined && body.gstRate !== null) payload.gstRate = body.gstRate;
    for (const k of ['deliveryGstRate', 'platformFeeGstRate', 'packagingGstRate']) {
        if (body[k] !== undefined && body[k] !== null) payload[k] = body[k];
    }
    if (body.tipsEnabled !== undefined) payload.tipsEnabled = body.tipsEnabled;
    if (body.tipPresets !== undefined) payload.tipPresets = body.tipPresets;
    if (body.tipMaxAmount !== undefined && body.tipMaxAmount !== null) payload.tipMaxAmount = body.tipMaxAmount;

    const created = await FoodFeeSettings.create(payload);
    return created.toObject();
}

// ----- Referral Settings (admin) -----
export async function getReferralSettings() {
    const doc = await FoodReferralSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
    return { referralSettings: doc || null };
}

export async function upsertReferralSettings(body = {}) {
    const existing = await FoodReferralSettings.findOne({ isActive: true }).sort({ createdAt: -1 });
    if (existing) {
        const $set = {};

        if (body.referralRewardUser !== undefined) $set.referralRewardUser = Math.max(0, Number(body.referralRewardUser) || 0);
        if (body.referralRewardDelivery !== undefined) $set.referralRewardDelivery = Math.max(0, Number(body.referralRewardDelivery) || 0);
        if (body.referralLimitUser !== undefined) $set.referralLimitUser = Math.max(0, Number(body.referralLimitUser) || 0);
        if (body.referralLimitDelivery !== undefined) $set.referralLimitDelivery = Math.max(0, Number(body.referralLimitDelivery) || 0);
        if (body.isActive !== undefined) $set.isActive = Boolean(body.isActive);

        if (!Object.keys($set).length) return existing.toObject();
        const updated = await FoodReferralSettings.findByIdAndUpdate(existing._id, { $set }, { new: true }).lean();
        return updated;
    }

    const created = await FoodReferralSettings.create({
        referralRewardUser: Math.max(0, Number(body.referralRewardUser) || 0),
        referralRewardDelivery: Math.max(0, Number(body.referralRewardDelivery) || 0),
        referralLimitUser: Math.max(0, Number(body.referralLimitUser) || 0),
        referralLimitDelivery: Math.max(0, Number(body.referralLimitDelivery) || 0),
        isActive: body.isActive !== false
    });
    return created.toObject();
}

// ----- Safety / Emergency Reports (admin) -----
export async function getSafetyEmergencyReports(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 100);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const filter = {};
    if (query.status && ['unread', 'read', 'urgent', 'resolved'].includes(String(query.status))) {
        filter.status = String(query.status);
    }
    if (query.priority && ['low', 'medium', 'high', 'critical'].includes(String(query.priority))) {
        filter.priority = String(query.priority);
    }
    if (query.search && String(query.search).trim()) {
        const raw = String(query.search).trim().slice(0, 120);
        const term = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [
            { userName: { $regex: term, $options: 'i' } },
            { userEmail: { $regex: term, $options: 'i' } },
            { message: { $regex: term, $options: 'i' } }
        ];
    }

    const [list, total] = await Promise.all([
        FoodSafetyEmergencyReport.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        FoodSafetyEmergencyReport.countDocuments(filter)
    ]);

    return {
        safetyEmergencies: list || [],
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 }
    };
}

export async function updateSafetyEmergencyStatus(id, status) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) throw new ValidationError('Invalid report id');
    const next = String(status);
    if (!['unread', 'read', 'urgent', 'resolved'].includes(next)) throw new ValidationError('Invalid status');
    const updated = await FoodSafetyEmergencyReport.findByIdAndUpdate(
        id,
        { $set: { status: next } },
        { new: true }
    ).lean();
    return updated;
}

export async function updateSafetyEmergencyPriority(id, priority) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) throw new ValidationError('Invalid report id');
    const next = String(priority);
    if (!['low', 'medium', 'high', 'critical'].includes(next)) throw new ValidationError('Invalid priority');
    const updated = await FoodSafetyEmergencyReport.findByIdAndUpdate(
        id,
        { $set: { priority: next } },
        { new: true }
    ).lean();
    return updated;
}

export async function deleteSafetyEmergencyReport(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) throw new ValidationError('Invalid report id');
    const deleted = await FoodSafetyEmergencyReport.findByIdAndDelete(id).lean();
    return deleted;
}

export async function getContactMessages(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 100);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    // Fix old records with 'User' instead of 'FoodUser' for population to work
    await FeedbackExperience.updateMany({ userModel: 'User' }, { $set: { userModel: 'FoodUser' } });

    const filter = {};
    if (query.rating && !isNaN(query.rating)) {
        filter.rating = parseInt(query.rating);
    }

    if (query.search && String(query.search).trim()) {
        const term = String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const searchRegex = new RegExp(term, 'i');
        
        const [users, restaurants, partners] = await Promise.all([
            FoodUser.find({
                $or: [{ name: searchRegex }, { email: searchRegex }, { phone: searchRegex }]
            }).select('_id').lean(),
            FoodRestaurant.find({
                $or: [{ restaurantName: searchRegex }, { ownerEmail: searchRegex }, { ownerPhone: searchRegex }]
            }).select('_id').lean(),
            FoodDeliveryPartner.find({
                $or: [{ name: searchRegex }, { email: searchRegex }, { phone: searchRegex }]
            }).select('_id').lean()
        ]);

        filter.$or = [
            { comment: searchRegex },
            { userId: { $in: [...users.map(u => u._id), ...restaurants.map(r => r._id), ...partners.map(p => p._id)] } }
        ];
    }

    const [list, total] = await Promise.all([
        FeedbackExperience.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('userId')
            .lean(),
        FeedbackExperience.countDocuments(filter)
    ]);

    const reviews = list.map((doc) => {
        const user = (doc.userId && typeof doc.userId === 'object') ? doc.userId : {};
        return {
            _id: doc._id,
            customer: {
                name: user.name || user.restaurantName || 'Unknown',
                email: user.email || user.ownerEmail || 'N/A',
                phone: user.phone || user.ownerPhone || 'N/A'
            },
            comment: doc.comment || '',
            rating: doc.rating || 0,
            submittedAt: doc.createdAt,
            module: doc.module
        };
    });

    return {
        reviews,
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit) || 1
        }
    };
}

// ----- Delivery Cash Limit (settings used by delivery wallet / withdrawal min) -----
export async function getDeliveryCashLimitSettings() {
    const doc = await FoodDeliveryCashLimit.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
    const settings = doc || { deliveryCashLimit: 0, deliveryWithdrawalLimit: 100, isActive: true };
    return {
        deliveryCashLimit: Number(settings.deliveryCashLimit) || 0,
        deliveryWithdrawalLimit: Number(settings.deliveryWithdrawalLimit) || 100
    };
}

// ----- Delivery Emergency Help (admin) -----
export async function getDeliveryEmergencyHelp() {
    const doc = await FoodDeliveryEmergencyHelp.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
    const data = doc || {
        medicalEmergency: '',
        accidentHelpline: '',
        contactPolice: '',
        insurance: '',
        isActive: true
    };
    return {
        medicalEmergency: data.medicalEmergency || '',
        accidentHelpline: data.accidentHelpline || '',
        contactPolice: data.contactPolice || '',
        insurance: data.insurance || ''
    };
}

export async function upsertDeliveryEmergencyHelp(body = {}) {
    const existing = await FoodDeliveryEmergencyHelp.findOne({ isActive: true }).sort({ createdAt: -1 });
    if (existing) {
        if (body.medicalEmergency !== undefined) existing.medicalEmergency = String(body.medicalEmergency || '').trim();
        if (body.accidentHelpline !== undefined) existing.accidentHelpline = String(body.accidentHelpline || '').trim();
        if (body.contactPolice !== undefined) existing.contactPolice = String(body.contactPolice || '').trim();
        if (body.insurance !== undefined) existing.insurance = String(body.insurance || '').trim();
        await existing.save();
        return {
            medicalEmergency: existing.medicalEmergency || '',
            accidentHelpline: existing.accidentHelpline || '',
            contactPolice: existing.contactPolice || '',
            insurance: existing.insurance || ''
        };
    }
    const created = await FoodDeliveryEmergencyHelp.create({
        medicalEmergency: String(body.medicalEmergency || '').trim(),
        accidentHelpline: String(body.accidentHelpline || '').trim(),
        contactPolice: String(body.contactPolice || '').trim(),
        insurance: String(body.insurance || '').trim(),
        isActive: true
    });
    return {
        medicalEmergency: created.medicalEmergency || '',
        accidentHelpline: created.accidentHelpline || '',
        contactPolice: created.contactPolice || '',
        insurance: created.insurance || ''
    };
}

export async function getRestaurantReviews(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 1000);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const filter = {
        'ratings.restaurant.rating': { $exists: true, $ne: null }
    };

    if (query.search && String(query.search).trim()) {
        const term = String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const searchRegex = new RegExp(term, 'i');
        
        const restaurants = await FoodRestaurant.find({
            $or: [{ restaurantName: searchRegex }]
        }).select('_id').lean();
        
        const customers = await FoodUser.find({
            $or: [{ name: searchRegex }, { email: searchRegex }]
        }).select('_id').lean();

        filter.$or = [
            { orderId: searchRegex },
            { 'ratings.restaurant.comment': searchRegex },
            { restaurantId: { $in: restaurants.map(r => r._id) } },
            { userId: { $in: customers.map(c => c._id) } }
        ];
    }

    const [docs, total] = await Promise.all([
        FoodOrder.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('userId', 'name email phone')
            .populate('restaurantId', 'restaurantName')
            .select('orderId userId restaurantId ratings.restaurant createdAt')
            .lean(),
        FoodOrder.countDocuments(filter)
    ]);

    const reviews = docs.map((doc, index) => ({
        sl: skip + index + 1,
        orderId: doc.orderId,
        restaurant: doc.restaurantId?.restaurantName || 'Unknown',
        restaurantId: doc.restaurantId?._id || 'N/A',
        customer: doc.userId?.name || 'Unknown',
        customerId: doc.userId?._id || 'N/A',
        review: doc.ratings?.restaurant?.comment || '',
        rating: doc.ratings?.restaurant?.rating || 0,
        submittedAt: doc.createdAt
    }));

    return { reviews, total, page, limit };
}

export async function getRestaurantById(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const [restaurant, timings] = await Promise.all([
        FoodRestaurant.findById(id)
            .select('-__v')
            .populate('zoneId', 'name zoneName serviceLocation isActive')
            .lean(),
        getOutletTimingsForRestaurant(id).catch(() => ({ outletTimings: getDefaultOutletTimingsShape() })),
    ]);
    if (!restaurant) return null;
    return {
        ...restaurant,
        outletTimings: timings?.outletTimings || getDefaultOutletTimingsShape(),
    };
}

export async function getRestaurantAnalytics(restaurantId) {
    if (!restaurantId || !mongoose.Types.ObjectId.isValid(restaurantId)) return null;
    const rId = new mongoose.Types.ObjectId(restaurantId);

    const [restaurant, commissionDoc, orders, txRows] = await Promise.all([
        FoodRestaurant.findById(rId).lean(),
        FoodRestaurantCommission.findOne({ restaurantId: rId, status: { $ne: false } }).lean(),
        FoodOrder.find({
            $or: [
                { restaurantId: rId },
                { 'restaurantSettlement.restaurantId': rId },
                { 'pickups.restaurantId': rId },
            ],
        }).lean(),
        FoodTransaction.find({ restaurantId: rId })
            .populate('orderId', 'orderStatus createdAt pricing')
            .sort({ createdAt: -1 })
            .lean(),
    ]);

    if (!restaurant) return null;

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const completedOrders = orders.filter(o => o.orderStatus === 'delivered');
    const cancelledOrders = orders.filter(o => ['cancelled_by_user', 'cancelled_by_restaurant', 'cancelled_by_admin'].includes(o.orderStatus));

    // Money metrics should come from the ledger (FoodTransaction), not FoodOrder.
    // Prefer settlement payout for this restaurant when present (fixes legacy summed primary txs).
    const completedTx = (txRows || []).filter((tx) => {
        const orderStatus = tx?.orderId?.orderStatus;
        if (orderStatus) return orderStatus === 'delivered';
        return tx?.status === 'captured' || tx?.status === 'authorized' || tx?.status === 'settled';
    });

    const sum = (arr, pick) => (arr || []).reduce((s, it) => s + (Number(pick(it)) || 0), 0);

    const restaurantShareForOrder = (order) => {
        const settlements = Array.isArray(order?.restaurantSettlement)
            ? order.restaurantSettlement
            : [];
        const row = settlements.find(
            (s) => String(s?.restaurantId?._id || s?.restaurantId || '') === String(rId),
        );
        if (row) return Math.max(0, Number(row.restaurantPayout) || 0);
        return null;
    };

    // 1) Total order value (gross customer paid) — only primary txs to avoid multi-resto double count
    const totalRevenue = sum(
        completedTx.filter((tx) => tx.isPrimary !== false),
        (tx) => tx?.amounts?.totalCustomerPaid ?? tx?.pricing?.total ?? tx?.orderId?.pricing?.total,
    );

    // 2) Restaurant share (payout to restaurant)
    const restaurantEarning = completedOrders.reduce((sumE, order) => {
        const fromSettlement = restaurantShareForOrder(order);
        if (fromSettlement != null) return sumE + fromSettlement;
        const tx = completedTx.find((t) => String(t.orderId?._id || t.orderId) === String(order._id));
        return sumE + (Number(tx?.amounts?.restaurantShare) || 0);
    }, 0);

    // 3) Restaurant commission paid to admin
    const totalCommission = completedOrders.reduce((sumC, order) => {
        const settlements = Array.isArray(order?.restaurantSettlement)
            ? order.restaurantSettlement
            : [];
        const row = settlements.find(
            (s) => String(s?.restaurantId?._id || s?.restaurantId || '') === String(rId),
        );
        if (row) return sumC + (Number(row.commission) || 0);
        const tx = completedTx.find((t) => String(t.orderId?._id || t.orderId) === String(order._id));
        return sumC + (Number(tx?.amounts?.restaurantCommission ?? tx?.pricing?.restaurantCommission) || 0);
    }, 0);

    // 4) Restaurant profit (in this system, equals restaurant share)
    const restaurantProfit = restaurantEarning;

    const monthlyCompletedOrders = completedOrders.filter((o) => {
        const d = new Date(o.createdAt);
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    });
    const monthlyProfit = monthlyCompletedOrders.reduce((sumM, order) => {
        const fromSettlement = restaurantShareForOrder(order);
        if (fromSettlement != null) return sumM + fromSettlement;
        const tx = completedTx.find((t) => String(t.orderId?._id || t.orderId) === String(order._id));
        return sumM + (Number(tx?.amounts?.restaurantShare) || 0);
    }, 0);

    const yearlyCompletedOrders = completedOrders.filter((o) => {
        const d = new Date(o.createdAt);
        return d.getFullYear() === currentYear;
    });
    const yearlyProfit = yearlyCompletedOrders.reduce((sumY, order) => {
        const fromSettlement = restaurantShareForOrder(order);
        if (fromSettlement != null) return sumY + fromSettlement;
        const tx = completedTx.find((t) => String(t.orderId?._id || t.orderId) === String(order._id));
        return sumY + (Number(tx?.amounts?.restaurantShare) || 0);
    }, 0);

    const totalOrdersCount = orders.length;
    const primaryCompletedTx = completedTx.filter((tx) => tx.isPrimary !== false);
    const avgOrderValue = primaryCompletedTx.length > 0 ? totalRevenue / primaryCompletedTx.length : 0;

    const uniqueCustomers = new Set(orders.map(o => String(o.userId))).size;
    const customerOrderCounts = orders.reduce((acc, o) => {
        const uid = String(o.userId);
        acc[uid] = (acc[uid] || 0) + 1;
        return acc;
    }, {});
    const repeatCustomers = Object.values(customerOrderCounts).filter(count => count > 1).length;

    // 5) Restaurant commission percent
    const commissionType = commissionDoc?.defaultCommission?.type || 'percentage';
    const commissionValue = Number(commissionDoc?.defaultCommission?.value || 0) || 0;
    const completedSubtotal = sum(completedTx, (tx) => tx?.pricing?.subtotal ?? tx?.orderId?.pricing?.subtotal);
    const computedCommissionPercent =
        commissionType === 'percentage'
            ? commissionValue
            : (completedSubtotal > 0 ? (totalCommission / completedSubtotal) * 100 : 0);

    const analytics = {
        totalOrders: totalOrdersCount,
        cancelledOrders: cancelledOrders.length,
        completedOrders: completedOrders.length,
        averageRating: Number(restaurant.rating || 0),
        totalRatings: Number(restaurant.totalRatings || 0),
        commissionPercentage: computedCommissionPercent,
        monthlyProfit,
        yearlyProfit,
        averageOrderValue: avgOrderValue,
        totalRevenue,
        totalCommission,
        restaurantEarning, // restaurant share
        restaurantProfit,
        monthlyOrders: monthlyCompletedOrders.length,
        yearlyOrders: yearlyCompletedOrders.length,
        averageMonthlyProfit: monthlyProfit, // Placeholder: can be improved if historical data exists
        averageYearlyProfit: yearlyProfit,   // Placeholder: can be improved if historical data exists
        status: restaurant.status === 'approved' ? 'active' : 'inactive',
        joinDate: restaurant.createdAt,
        totalCustomers: uniqueCustomers,
        repeatCustomers,
        cancellationRate: totalOrdersCount > 0 ? (cancelledOrders.length / totalOrdersCount) * 100 : 0,
        completionRate: totalOrdersCount > 0 ? (completedOrders.length / totalOrdersCount) * 100 : 0
    };

    const paymentSummary = {
        // Pricing (what customer paid components)
        subtotal: sum(completedTx, (tx) => tx?.pricing?.subtotal ?? tx?.orderId?.pricing?.subtotal),
        tax: sum(completedTx, (tx) => tx?.pricing?.tax ?? tx?.amounts?.taxAmount ?? tx?.orderId?.pricing?.tax),
        packagingFee: sum(completedTx, (tx) => tx?.pricing?.packagingFee ?? tx?.orderId?.pricing?.packagingFee),
        deliveryFee: sum(completedTx, (tx) => tx?.pricing?.deliveryFee ?? tx?.orderId?.pricing?.deliveryFee),
        platformFee: sum(completedTx, (tx) => tx?.pricing?.platformFee ?? tx?.orderId?.pricing?.platformFee),
        discount: sum(completedTx, (tx) => tx?.pricing?.discount ?? tx?.orderId?.pricing?.discount),
        total: totalRevenue,
        currency: 'INR',

        // Split (who got what)
        restaurantShare: restaurantEarning,
        restaurantCommission: totalCommission,
        riderShare: sum(completedTx, (tx) => tx?.amounts?.riderShare),
        platformNetProfit: sum(completedTx, (tx) => tx?.amounts?.platformNetProfit),
    };

    return { restaurant, analytics, paymentSummary };
}

export async function getRestaurantMenuById(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodRestaurant.findById(id).select('menu').lean();
    if (!doc) return null;
    return doc.menu || { sections: [] };
}

export async function updateRestaurantMenuById(id, menu) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodRestaurant.findById(id);
    if (!doc) return null;
    const sections = Array.isArray(menu?.sections) ? menu.sections : [];
    doc.menu = { sections };
    await doc.save();
    return doc.menu || { sections: [] };
}

export async function getPendingRestaurants() {
    const restaurants = await FoodRestaurant.find({
        $or: [
            { status: { $in: ['pending', 'rejected'] } },
            { profileReviewStatus: 'pending' },
        ],
        status: { $ne: 'banned' },
        bannedAt: { $exists: false },
    })
        .populate('zoneId', 'name zoneName')
        .sort({ createdAt: -1 })
        .lean();
    // An outlet's request says which restaurant it belongs to.
    const parentIds = [...new Set(restaurants.map((r) => r.parentRestaurantId).filter(Boolean).map(String))];
    const parentNames = new Map(
        (parentIds.length ? await FoodRestaurant.find({ _id: { $in: parentIds } }).select('restaurantName').lean() : [])
            .map((p) => [String(p._id), p.restaurantName]),
    );
    return restaurants
        .filter((r) => !isRestaurantBanned(r))
        .map((r, i) => ({
        ...r,
        sl: i + 1,
        zone: r.zoneId?.zoneName || r.zoneId?.name || null,
        mainRestaurantName: r.parentRestaurantId ? (parentNames.get(String(r.parentRestaurantId)) || '') : undefined,
    }));
}

export async function updateRestaurantById(id, body = {}) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodRestaurant.findById(id);
    if (!doc) return null;

    const toStr = (v) => (v != null ? String(v).trim() : '');
    const toFinite = (v) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : undefined;
    };

    if (body.name !== undefined || body.restaurantName !== undefined) {
        const name = toStr(body.name !== undefined ? body.name : body.restaurantName);
        if (!name) throw new ValidationError('Restaurant name cannot be empty');
        doc.restaurantName = name;
    }

    if (body.ownerName !== undefined) doc.ownerName = toStr(body.ownerName);
    if (body.ownerEmail !== undefined) doc.ownerEmail = toStr(body.ownerEmail).toLowerCase();
    if (body.ownerPhone !== undefined) doc.ownerPhone = toStr(body.ownerPhone);
    if (body.primaryContactNumber !== undefined) doc.primaryContactNumber = toStr(body.primaryContactNumber);

    if (body.pureVegRestaurant !== undefined) {
        doc.pureVegRestaurant = parseBooleanLike(body.pureVegRestaurant, 'pureVegRestaurant');
    }

    if (body.isAcceptingOrders !== undefined) {
        doc.isAcceptingOrders = parseBooleanLike(body.isAcceptingOrders, 'isAcceptingOrders');
    }

    if (body.cuisines !== undefined) {
        if (Array.isArray(body.cuisines)) {
            doc.cuisines = body.cuisines
                .map((c) => toStr(c))
                .filter(Boolean)
                .slice(0, 50);
        } else if (typeof body.cuisines === 'string') {
            doc.cuisines = body.cuisines
                .split(',')
                .map((c) => toStr(c))
                .filter(Boolean)
                .slice(0, 50);
        } else {
            throw new ValidationError('cuisines must be an array or comma-separated string');
        }
    }

    if (body.outletTimings !== undefined) {
        const outletTimings = parseOutletTimingsInput(body.outletTimings);
        if (!outletTimings) {
            throw new ValidationError('outletTimings must be an object keyed by day name');
        }
        await upsertOutletTimingsForRestaurant(id, outletTimings);
    }

    if (body.offer !== undefined) doc.offer = toStr(body.offer);

    // Admin edits the restaurant's preparation time; the customer-facing delivery time follows it.
    // A blank value leaves the saved times alone.
    if (body.estimatedDeliveryTime !== undefined) {
        const prepFields = prepTimeFields(toStr(body.estimatedDeliveryTime));
        if (prepFields) Object.assign(doc, prepFields);
    }
    if (body.estimatedDeliveryTimeMinutes !== undefined) {
        const minutes = toFiniteNumber(body.estimatedDeliveryTimeMinutes);
        if (minutes !== null && minutes < 0) {
            throw new ValidationError('estimatedDeliveryTimeMinutes must be >= 0');
        } else if (minutes !== null) {
            Object.assign(doc, prepTimeFields(`${Math.round(minutes)} mins`));
        }
    }

    // Business & Docs
    if (body.panNumber !== undefined) doc.panNumber = toStr(body.panNumber);
    if (body.nameOnPan !== undefined) doc.nameOnPan = toStr(body.nameOnPan);
    if (body.gstRegistered !== undefined) doc.gstRegistered = parseBooleanLike(body.gstRegistered, 'gstRegistered');
    if (body.gstNumber !== undefined) doc.gstNumber = toStr(body.gstNumber);
    if (body.gstLegalName !== undefined) doc.gstLegalName = toStr(body.gstLegalName);
    if (body.gstAddress !== undefined) doc.gstAddress = toStr(body.gstAddress);
    if (body.fssaiNumber !== undefined) doc.fssaiNumber = toStr(body.fssaiNumber);
    if (body.fssaiExpiry !== undefined) doc.fssaiExpiry = body.fssaiExpiry ? new Date(body.fssaiExpiry) : undefined;

    // Bank Details
    if (body.accountNumber !== undefined) doc.accountNumber = toStr(body.accountNumber);
    if (body.ifscCode !== undefined) doc.ifscCode = toStr(body.ifscCode);
    if (body.accountHolderName !== undefined) doc.accountHolderName = toStr(body.accountHolderName);
    if (body.accountType !== undefined) doc.accountType = toStr(body.accountType);
    if (body.upiId !== undefined) doc.upiId = toStr(body.upiId);

    // Featured Info
    if (body.featuredDish !== undefined) doc.featuredDish = toStr(body.featuredDish);
    if (body.featuredPrice !== undefined) doc.featuredPrice = toFinite(body.featuredPrice);

    // Images
    const getUrl = (v) => (v && typeof v === 'object' ? v.url : v);
    if (body.profileImage !== undefined) doc.profileImage = toStr(getUrl(body.profileImage)) || undefined;
    if (body.panImage !== undefined) doc.panImage = toStr(getUrl(body.panImage)) || undefined;
    if (body.gstImage !== undefined) doc.gstImage = toStr(getUrl(body.gstImage)) || undefined;
    if (body.fssaiImage !== undefined) doc.fssaiImage = toStr(getUrl(body.fssaiImage)) || undefined;

    if (body.menuImages !== undefined) {
        if (Array.isArray(body.menuImages)) {
            doc.menuImages = body.menuImages.map(m => toStr(getUrl(m))).filter(Boolean);
        } else {
            doc.menuImages = [toStr(getUrl(body.menuImages))].filter(Boolean);
        }
    }

    await doc.save();
    const updated = await FoodRestaurant.findById(id).select('-__v').populate('zoneId', 'name zoneName serviceLocation isActive').lean();
    if (!updated) return null;
    const { outletTimings } = await getOutletTimingsForRestaurant(id);
    return { ...updated, outletTimings };
}

export async function updateRestaurantStatus(id, body = {}) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const raw = body.status !== undefined ? body.status : body.isActive;
    const isActive = parseBooleanLike(raw, 'status');

    if (isActive) {
        return FoodRestaurant.findByIdAndUpdate(
            id,
            {
                $set: {
                    status: 'approved',
                    isActive: true,
                },
                $unset: {
                    bannedAt: 1,
                },
            },
            { new: true, runValidators: false }
        ).lean();
    }

    return FoodRestaurant.findByIdAndUpdate(
        id,
        {
            $set: {
                status: 'banned',
                isActive: false,
                bannedAt: new Date(),
                isAcceptingOrders: false,
            },
            $unset: {
                rejectedAt: 1,
                rejectionReason: 1,
            },
        },
        { new: true, runValidators: false }
    ).lean();
}

export async function updateRestaurantLocation(id, body = {}) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodRestaurant.findById(id);
    if (!doc) return null;

    const source = (body.location && typeof body.location === 'object') ? body.location : body;
    const toStr = (v) => (v != null ? String(v).trim() : '');

    const coordinates = Array.isArray(source.coordinates) ? source.coordinates : [];
    const lngFromCoordinates = toFiniteNumber(coordinates[0]);
    const latFromCoordinates = toFiniteNumber(coordinates[1]);
    const latitude = toFiniteNumber(source.latitude ?? latFromCoordinates);
    const longitude = toFiniteNumber(source.longitude ?? lngFromCoordinates);

    const addressLine1 = toStr(source.addressLine1 || source.formattedAddress || source.address);
    const addressLine2 = toStr(source.addressLine2);
    const area = toStr(source.area);
    const city = toStr(source.city);
    const state = toStr(source.state);
    const pincode = toStr(source.pincode || source.zipCode || source.postalCode);
    const landmark = toStr(source.landmark);
    const formattedAddress = toStr(source.formattedAddress || source.address || addressLine1);

    if (!doc.location || typeof doc.location !== 'object') {
        doc.location = { type: 'Point' };
    }
    doc.location.type = 'Point';
    if (latitude !== null && longitude !== null) {
        doc.location.latitude = latitude;
        doc.location.longitude = longitude;
        doc.location.coordinates = [longitude, latitude];
    }
    doc.location.formattedAddress = formattedAddress;
    doc.location.address = toStr(source.address || formattedAddress);
    doc.location.addressLine1 = addressLine1;
    doc.location.addressLine2 = addressLine2;
    doc.location.area = area;
    doc.location.city = city;
    doc.location.state = state;
    doc.location.pincode = pincode;
    doc.location.landmark = landmark;

    // Keep flat fields in sync for legacy readers.
    doc.addressLine1 = addressLine1;
    doc.addressLine2 = addressLine2;
    doc.area = area;
    doc.city = city;
    doc.state = state;
    doc.pincode = pincode;
    doc.landmark = landmark;

    if (body.zoneId !== undefined) {
        const zoneId = String(body.zoneId || '').trim();
        if (!zoneId) {
            doc.zoneId = undefined;
        } else if (!mongoose.Types.ObjectId.isValid(zoneId)) {
            throw new ValidationError('Invalid zoneId');
        } else {
            doc.zoneId = new mongoose.Types.ObjectId(zoneId);
        }
    }

    await doc.save();
    return FoodRestaurant.findById(id).select('-__v').populate('zoneId', 'name zoneName serviceLocation isActive').lean();
}

// ----- Categories -----
export async function getCategories(query) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 100, 1), 1000);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const filter = {};
    if (query.search && String(query.search).trim()) {
        const term = String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [{ name: { $regex: term, $options: 'i' } }];
    }
    const activeFilter = query.status !== undefined ? query.status : query.isActive;
    if (activeFilter !== undefined) {
        filter.isActive = activeFilter;
    }
    if (query.isGlobal === true) {
        filter.$and = [...(filter.$and || []), { $or: GLOBAL_CATEGORY_FILTER }];
    }
    let restaurantScopeId = null;
    if (query.restaurantId && mongoose.Types.ObjectId.isValid(String(query.restaurantId))) {
        const restaurantObjectId = new mongoose.Types.ObjectId(String(query.restaurantId));
        restaurantScopeId = restaurantObjectId;
        // Its own categories, plus the admin (global) categories its foods are filed under.
        const usedGlobalIds = (await FoodItem.distinct('categoryId', { restaurantId: restaurantObjectId })).filter(Boolean);
        filter.$and = [...(filter.$and || []), {
            $or: [
                { restaurantId: restaurantObjectId },
                { createdByRestaurantId: restaurantObjectId },
                ...(usedGlobalIds.length ? [{ _id: { $in: usedGlobalIds }, $or: GLOBAL_CATEGORY_FILTER }] : [])
            ]
        }];
    }
    // Optional zone filter for admin list.
    // - zoneId=global => only global categories (zoneId missing)
    // - zoneId=<ObjectId> => only categories bound to that zone
    if (query.zoneId && String(query.zoneId).trim()) {
        const zid = String(query.zoneId).trim();
        if (zid === 'global') {
            filter.$or = [...(filter.$or || []), { zoneId: { $exists: false } }, { zoneId: null }];
        } else if (mongoose.Types.ObjectId.isValid(zid)) {
            filter.zoneId = new mongoose.Types.ObjectId(zid);
        }
    }
    if (query.approvalStatus) {
        const approvalStatus = String(query.approvalStatus);
        if (approvalStatus === 'pending') {
            filter.$and = [...(filter.$and || []), {
                $or: [
                    { approvalStatus: 'pending' },
                    { approvalStatus: { $exists: false }, isApproved: false }
                ]
            }];
        } else {
            filter.approvalStatus = approvalStatus;
        }
    } else if (query.isApproved !== undefined) {
        if (query.isApproved === true) {
            filter.$and = [...(filter.$and || []), {
                $or: [
                    { approvalStatus: 'approved' },
                    { approvalStatus: { $exists: false }, isApproved: { $ne: false } }
                ]
            }];
        } else {
            filter.$and = [...(filter.$and || []), {
                $or: [
                    { approvalStatus: 'pending' },
                    { approvalStatus: { $exists: false }, isApproved: false }
                ]
            }];
        }
    }

    const [list, total] = await Promise.all([
        FoodCategory.find(filter)
            .sort({ sortOrder: 1, createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        FoodCategory.countDocuments(filter)
    ]);
    // Active/inactive over the whole filtered set (not just this page); the status filter itself is ignored here.
    const { isActive: _ignored, ...withoutStatus } = filter;
    const [activeTotal, inactiveTotal] = await Promise.all([
        FoodCategory.countDocuments({ ...withoutStatus, isActive: { $ne: false } }),
        FoodCategory.countDocuments({ ...withoutStatus, isActive: false })
    ]);

    const statsById = await backfillLegacyCategoryWorkflow(list);
    if (restaurantScopeId) {
        // A global category is shared by many restaurants: in this restaurant's view count only its own foods.
        const globalIds = list.filter((c) => !c.restaurantId).map((c) => c._id);
        if (globalIds.length) {
            const own = await FoodItem.aggregate([
                { $match: { restaurantId: restaurantScopeId, categoryId: { $in: globalIds } } },
                { $group: {
                    _id: '$categoryId',
                    totalFoods: { $sum: 1 },
                    vegFoods: { $sum: { $cond: [{ $eq: ['$foodType', 'Veg'] }, 1, 0] } },
                    approvedFoods: { $sum: { $cond: [{ $eq: ['$approvalStatus', 'approved'] }, 1, 0] } },
                } },
            ]);
            for (const row of own) statsById.set(String(row._id), row);
        }
    }
    const restaurantIds = Array.from(
        new Set(
            list
                .flatMap((category) => [category?.restaurantId, category?.createdByRestaurantId])
                .map((value) => (value ? String(value) : ''))
                .filter(Boolean)
        )
    );
    const restaurants = restaurantIds.length
        ? await FoodRestaurant.find({ _id: { $in: restaurantIds } })
            .select('restaurantName ownerName ownerPhone')
            .lean()
        : [];
    const restaurantMap = new Map(restaurants.map((restaurant) => [String(restaurant._id), restaurant]));

    const hydratedList = list.map((category) => ({
        ...category,
        restaurantId: category?.restaurantId ? restaurantMap.get(String(category.restaurantId)) || category.restaurantId : category.restaurantId,
        createdByRestaurantId: category?.createdByRestaurantId ? restaurantMap.get(String(category.createdByRestaurantId)) || category.createdByRestaurantId : category.createdByRestaurantId
    }));
    const categories = hydratedList.map((category) => serializeCategoryForResponse(category, { includeCounts: true, statsById }));

    return { categories, total, page, limit, activeTotal, inactiveTotal };
}

export async function createCategory(body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) throw new ValidationError('Category name is required');
    const doc = new FoodCategory({
        name,
        image: typeof body.image === 'string' ? body.image.trim() : '',
        type: typeof body.type === 'string' ? body.type.trim() : '',
        foodTypeScope: normalizeCategoryFoodTypeScope(body.foodTypeScope, 'Both'),
        zoneId:
            body.zoneId && String(body.zoneId).trim()
                ? (() => {
                    const zid = String(body.zoneId).trim();
                    if (zid === 'global') return undefined;
                    if (!mongoose.Types.ObjectId.isValid(zid)) throw new ValidationError('Invalid zoneId');
                    return new mongoose.Types.ObjectId(zid);
                })()
                : undefined,
        isActive: body.isActive !== false,
        sortOrder: Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 0,
        // Admin-created categories are globally available immediately.
        approvalStatus: 'approved',
        isApproved: true,
        approvedAt: new Date(),
        rejectionReason: '',
        restaurantId: undefined,
        createdByRestaurantId: undefined
    });
    await doc.save();
    return doc.toObject();
}

export async function approveCategory(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodCategory.findById(id);
    if (!doc) return null;

    if (!doc.createdByRestaurantId && doc.restaurantId) {
        doc.createdByRestaurantId = doc.restaurantId;
    }
    doc.approvalStatus = 'approved';
    doc.isApproved = true;
    doc.approvedAt = new Date();
    doc.rejectedAt = undefined;
    doc.rejectionReason = '';
    await doc.save();
    return doc.toObject();
}

export async function rejectCategory(id, reason) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodCategory.findById(id);
    if (!doc) return null;
    if (!doc.restaurantId && !doc.createdByRestaurantId) {
        throw new ValidationError('Only restaurant-created categories can be rejected');
    }

    if (!doc.createdByRestaurantId && doc.restaurantId) {
        doc.createdByRestaurantId = doc.restaurantId;
    }
    doc.approvalStatus = 'rejected';
    doc.isApproved = false;
    doc.rejectionReason = String(reason || '').trim();
    doc.rejectedAt = new Date();
    doc.approvedAt = undefined;
    await doc.save();
    return doc.toObject();
}

export async function makeCategoryGlobal(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodCategory.findById(id);
    if (!doc) return null;

    if (!doc.restaurantId && !doc.createdByRestaurantId) {
        return doc.toObject();
    }
    if (String(doc.approvalStatus || '') !== 'approved' && doc.isApproved !== true) {
        throw new ValidationError('Only approved categories can be made global');
    }

    doc.createdByRestaurantId = doc.createdByRestaurantId || doc.restaurantId;
    doc.restaurantId = undefined;
    doc.zoneId = undefined;
    doc.approvalStatus = 'approved';
    doc.isApproved = true;
    doc.rejectionReason = '';
    doc.globalizedAt = new Date();
    doc.approvedAt = doc.approvedAt || new Date();
    await doc.save();
    return doc.toObject();
}

export async function updateCategory(id, body) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodCategory.findById(id);
    if (!doc) return null;

    const nextFoodTypeScope = body.foodTypeScope !== undefined
        ? normalizeCategoryFoodTypeScope(body.foodTypeScope, doc.foodTypeScope || 'Both')
        : normalizeCategoryFoodTypeScope(doc.foodTypeScope, 'Both');

    if (body.foodTypeScope !== undefined && nextFoodTypeScope !== 'Both') {
        const incompatibleFoods = await FoodItem.countDocuments({
            categoryId: doc._id,
            foodType: nextFoodTypeScope === 'Veg' ? 'Non-Veg' : 'Veg'
        });
        if (incompatibleFoods > 0) {
            throw new ValidationError(`This category already has ${incompatibleFoods} food item(s) outside the selected diet scope`);
        }
    }

    if (body.name !== undefined) doc.name = String(body.name || '').trim();
    if (body.image !== undefined) {
        const nextImage = String(body.image || '').trim();
        if (nextImage !== doc.image) {
            await deleteFoodImageAsset({ publicId: doc.imagePublicId, url: doc.image });
            doc.image = nextImage;
            doc.imagePublicId = String(body.imagePublicId || '').trim();
        }
    }
    if (body.type !== undefined) doc.type = String(body.type || '').trim();
    if (body.foodTypeScope !== undefined) doc.foodTypeScope = nextFoodTypeScope;
    if (!doc.restaurantId && doc.createdByRestaurantId) {
        doc.zoneId = undefined;
    } else if (body.zoneId !== undefined) {
        const raw = String(body.zoneId || '').trim();
        if (!raw || raw === 'global') {
            doc.zoneId = undefined;
        } else {
            if (!mongoose.Types.ObjectId.isValid(raw)) throw new ValidationError('Invalid zoneId');
            doc.zoneId = new mongoose.Types.ObjectId(raw);
        }
    }
    if (body.isActive !== undefined) {
        const nextActive = body.isActive !== false;
        if (nextActive) {
            doc.isActive = true;
            doc.adminDeactivated = false;
        } else {
            doc.isActive = false;
            doc.adminDeactivated = true;
        }
    }
    if (body.sortOrder !== undefined) doc.sortOrder = Number(body.sortOrder) || 0;
    if (!doc.createdByRestaurantId && doc.restaurantId) {
        doc.createdByRestaurantId = doc.restaurantId;
    }
    await doc.save();
    return doc.toObject();
}

export async function deleteCategory(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const inUse = await FoodItem.countDocuments({ categoryId: id });
    if (inUse > 0) {
        throw new ValidationError('This category has items. Deactivate it instead of deleting.');
    }
    const existing = await FoodCategory.findById(id).lean();
    if (!existing) return null;

    await deleteFoodImageAsset({
        publicId: existing.imagePublicId,
        url: existing.image,
    });
    await FoodCategory.findByIdAndDelete(id);
    return { id };
}

export async function toggleCategoryStatus(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodCategory.findById(id);
    if (!doc) return null;
    const currentlyVisible = doc.isActive !== false && doc.adminDeactivated !== true;
    const nextActive = !currentlyVisible;
    doc.isActive = nextActive;
    doc.adminDeactivated = !nextActive;
    if (!doc.createdByRestaurantId && doc.restaurantId) {
        doc.createdByRestaurantId = doc.restaurantId;
    }
    await doc.save();
    return doc.toObject();
}

// ----- Restaurant Add-ons approval (admin) -----
export async function getRestaurantAddonsAdmin(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 200);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const filter = { isDeleted: { $ne: true } };

    const approvalStatus = String(query.approvalStatus || '').trim();
    if (approvalStatus && ['pending', 'approved', 'rejected'].includes(approvalStatus)) {
        filter.approvalStatus = approvalStatus;
    }

    if (query.restaurantId && mongoose.Types.ObjectId.isValid(String(query.restaurantId))) {
        filter.restaurantId = new mongoose.Types.ObjectId(String(query.restaurantId));
    }

    if (query.search && String(query.search).trim()) {
        const raw = String(query.search).trim().slice(0, 80);
        const term = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const matchingRestaurantIds = await FoodRestaurant.find({
            restaurantName: { $regex: term, $options: 'i' }
        })
            .select('_id')
            .lean();

        filter.$or = [
            { 'draft.name': { $regex: term, $options: 'i' } },
            { restaurantId: { $in: matchingRestaurantIds.map((restaurant) => restaurant._id) } }
        ];
    }

    const [list, total] = await Promise.all([
        FoodAddon.find(filter)
            .sort({ requestedAt: -1, createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('restaurantId', 'restaurantName ownerName ownerPhone')
            .lean(),
        FoodAddon.countDocuments(filter)
    ]);

    const addons = list.map((a) => ({
        id: a._id,
        _id: a._id,
        restaurantId: a.restaurantId?._id ? String(a.restaurantId._id) : String(a.restaurantId),
        restaurant: a.restaurantId?._id
            ? {
                _id: a.restaurantId._id,
                name: a.restaurantId.restaurantName || '',
                ownerName: a.restaurantId.ownerName || '',
                ownerPhone: a.restaurantId.ownerPhone || ''
            }
            : null,
        approvalStatus: a.approvalStatus || 'pending',
        rejectionReason: a.rejectionReason || '',
        requestedAt: a.requestedAt,
        approvedAt: a.approvedAt,
        rejectedAt: a.rejectedAt,
        isAvailable: a.isAvailable !== false,
        draft: a.draft || null,
        published: a.published || null,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt
    }));

    return { addons, total, page, limit };
}

export async function updateRestaurantAddonAdmin(addonId, body) {
    if (!addonId || !mongoose.Types.ObjectId.isValid(String(addonId))) return null;
    const _id = new mongoose.Types.ObjectId(String(addonId));
    
    const addon = await FoodAddon.findOne({ _id, isDeleted: { $ne: true } });
    if (!addon) return null;

    const updatePayload = {};
    if (body.name !== undefined) updatePayload.name = String(body.name || '').trim();
    if (body.description !== undefined) updatePayload.description = String(body.description || '').trim();
    if (body.price !== undefined) {
        const p = Number(body.price);
        if (!Number.isFinite(p) || p < 0) throw new ValidationError('Price must be a valid positive number');
        updatePayload.price = p;
    }
    if (body.image !== undefined) updatePayload.image = String(body.image || '').trim();
    if (body.images !== undefined && Array.isArray(body.images)) {
        updatePayload.images = body.images.map(img => typeof img === 'string' ? img : img?.url).filter(Boolean);
    } else if (updatePayload.image) {
        updatePayload.images = [updatePayload.image];
    }

    // Update draft fields
    if (addon.draft) {
        Object.assign(addon.draft, updatePayload);
    } else {
        addon.draft = updatePayload;
    }

    // If already approved, update published state as well
    if (addon.approvalStatus === 'approved') {
        if (addon.published) {
            Object.assign(addon.published, updatePayload);
        } else {
            addon.published = updatePayload;
        }
    }

    if (body.isAvailable !== undefined) {
        addon.isAvailable = body.isAvailable === true;
    }

    await addon.save();
    return addon.toObject();
}

export async function approveRestaurantAddon(addonId) {
    if (!addonId || !mongoose.Types.ObjectId.isValid(String(addonId))) return null;
    const _id = new mongoose.Types.ObjectId(String(addonId));

    // Use update pipeline to copy draft -> published atomically.
    const updated = await FoodAddon.findOneAndUpdate(
        { _id, isDeleted: { $ne: true } },
        [
            {
                $set: {
                    published: '$draft',
                    approvalStatus: 'approved',
                    approvedAt: '$$NOW',
                    rejectedAt: null,
                    rejectionReason: ''
                }
            }
        ],
        { new: true }
    ).lean();

    if (updated?.restaurantId) {
        try {
            const { notifyOwnersSafely } = await import('../../../../core/notifications/firebase.service.js');
            await notifyOwnersSafely(
                [{ ownerType: 'RESTAURANT', ownerId: updated.restaurantId }],
                {
                    title: 'Addon Approved! Ã¢Å“â€¦',
                    body: `Your addon "${updated.published?.name || 'New Addon'}" has been approved and is now live.`,
                    image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                    data: {
                        type: 'addon_approved',
                        addonId: String(updated._id),
                        restaurantId: String(updated.restaurantId)
                    }
                }
            );
        } catch (e) {
            console.error('Failed to send addon approval notification:', e);
        }
    }

    return updated || null;
}

export async function rejectRestaurantAddon(addonId, reason) {
    if (!addonId || !mongoose.Types.ObjectId.isValid(String(addonId))) return null;
    const _id = new mongoose.Types.ObjectId(String(addonId));
    const rejectionReason = String(reason || '').trim();
    if (!rejectionReason) {
        throw new ValidationError('Rejection reason is required');
    }
    const updated = await FoodAddon.findOneAndUpdate(
        { _id, isDeleted: { $ne: true } },
        {
            $set: {
                approvalStatus: 'rejected',
                rejectionReason,
                rejectedAt: new Date()
            }
        },
        { new: true }
    ).lean();

    if (updated?.restaurantId) {
        try {
            const { notifyOwnersSafely } = await import('../../../../core/notifications/firebase.service.js');
            await notifyOwnersSafely(
                [{ ownerType: 'RESTAURANT', ownerId: updated.restaurantId }],
                {
                    title: 'Addon Rejected Ã¢ÂÅ’',
                    body: `Your addon request for "${updated.draft?.name || 'New Addon'}" was rejected. Reason: ${rejectionReason}`,
                    image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                    data: {
                        type: 'addon_rejected',
                        addonId: String(updated._id),
                        restaurantId: String(updated.restaurantId),
                        reason: rejectionReason
                    }
                }
            );
        } catch (e) {
            console.error('Failed to send addon rejection notification:', e);
        }
    }

    return updated || null;
}

// ----- Foods (separate collection) -----
export async function getFoods(query) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 100, 1), 1000);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;
    const filter = {};

    if (query.restaurantId && mongoose.Types.ObjectId.isValid(query.restaurantId)) {
        filter.restaurantId = query.restaurantId;
    }
    if (query.search && String(query.search).trim()) {
        const term = String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [
            { name: { $regex: term, $options: 'i' } },
            { categoryName: { $regex: term, $options: 'i' } }
        ];
    }
    if (query.approvalStatus && ['pending', 'approved', 'rejected'].includes(String(query.approvalStatus))) {
        filter.approvalStatus = String(query.approvalStatus);
    }

    const [list, total] = await Promise.all([
        FoodItem.find(filter)
            .select('restaurantId categoryId categoryName name description price variants image foodType isAvailable preparationTime availableFrom availableTo availableDays availableMonths approvalStatus createdAt updatedAt')
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        FoodItem.countDocuments(filter)
    ]);

    const restaurantIds = Array.from(new Set(list.map((f) => String(f.restaurantId)).filter(Boolean)));
    const restaurants = restaurantIds.length
        ? await FoodRestaurant.find({ _id: { $in: restaurantIds } }).select('restaurantName').lean()
        : [];
    const restaurantMap = new Map(restaurants.map((r) => [String(r._id), r.restaurantName]));

    const foods = list.map((f) => ({
        id: f._id,
        _id: f._id,
        restaurantId: f.restaurantId,
        restaurantName: restaurantMap.get(String(f.restaurantId)) || 'Unknown Restaurant',
        categoryId: f.categoryId || null,
        categoryName: f.categoryName || '',
        name: f.name,
        description: f.description || '',
        price: getFoodDisplayPrice(f),
        variants: serializeFoodVariants(f.variants),
        variations: serializeFoodVariants(f.variants),
        image: f.image || '',
        foodType: f.foodType || 'Non-Veg',
        isAvailable: f.isAvailable !== false,
        preparationTime: f.preparationTime || '',
        availableFrom: f.availableFrom || '',
        availableTo: f.availableTo || '',
        availableDays: f.availableDays || [],
        availableMonths: f.availableMonths || [],
        approvalStatus: f.approvalStatus || 'approved',
        createdAt: f.createdAt,
        updatedAt: f.updatedAt
    }));

    return { foods, total, page, limit };
}

const resolveAdminFoodCategory = async ({ categoryId, categoryName, foodType, pureVegRestaurant }) => {
    let resolvedCategoryId = null;
    let resolvedCategoryName = typeof categoryName === 'string' ? categoryName.trim() : '';
    let categoryDoc = null;

    if (categoryId) {
        if (!mongoose.Types.ObjectId.isValid(categoryId)) {
            throw new ValidationError('Invalid category id');
        }
        categoryDoc = await FoodCategory.findById(categoryId)
            .select('name foodTypeScope')
            .lean();
        if (!categoryDoc?._id) {
            throw new ValidationError('Category not found');
        }
        resolvedCategoryId = categoryDoc._id;
        resolvedCategoryName = categoryDoc.name || resolvedCategoryName;
    }

    if (!resolvedCategoryName) {
        throw new ValidationError('Category is required');
    }

    if (categoryDoc?.foodTypeScope) {
        if (pureVegRestaurant && String(categoryDoc.foodTypeScope || '') !== 'Veg') {
            throw new ValidationError('Pure veg restaurants can only use veg categories');
        }
        if (!categoryAllowsFoodType(categoryDoc.foodTypeScope, foodType)) {
            throw new ValidationError(`This ${categoryDoc.foodTypeScope} category cannot accept ${foodType} food`);
        }
    }

    return {
        categoryId: resolvedCategoryId,
        categoryName: resolvedCategoryName
    };
};

const getAdminFoodCreatePricing = (body = {}) => {
    const variants = normalizeFoodVariantsInput(extractRawFoodVariants(body));
    if (variants.length > 0) {
        return {
            price: getFoodDisplayPrice({ variants }),
            variants
        };
    }

    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0) throw new ValidationError('Price must be greater than 0');
    return {
        price,
        variants: []
    };
};

const getAdminFoodUpdatedPricing = (existing = {}, body = {}) => {
    const variantsTouched = body.variants !== undefined || body.variations !== undefined;
    const existingHasVariants = hasFoodVariants(existing);
    const update = {};

    if (variantsTouched) {
        const variants = normalizeFoodVariantsInput(extractRawFoodVariants(body));
        update.variants = variants;

        if (variants.length > 0) {
            update.price = getFoodDisplayPrice({ variants });
            return update;
        }

        const nextBasePrice = body.price !== undefined ? Number(body.price) : Number(existingHasVariants ? NaN : existing.price);
        if (!Number.isFinite(nextBasePrice) || nextBasePrice <= 0) {
            throw new ValidationError('Base price must be greater than 0 when variants are removed');
        }
        update.price = nextBasePrice;
        return update;
    }

    if (body.price !== undefined) {
        if (existingHasVariants) {
            throw new ValidationError('Update variants instead of base price for foods with variants');
        }
        const price = Number(body.price);
        if (!Number.isFinite(price) || price <= 0) throw new ValidationError('Price must be greater than 0');
        update.price = price;
    }

    return update;
};

export async function createFood(body) {
    const restaurantId = body.restaurantId;
    if (!restaurantId || !mongoose.Types.ObjectId.isValid(restaurantId)) {
        throw new ValidationError('Valid restaurantId is required');
    }
    const restaurant = await FoodRestaurant.findById(restaurantId)
        .select('pureVegRestaurant')
        .lean();
    if (!restaurant?._id) {
        throw new ValidationError('Restaurant not found');
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) throw new ValidationError('Food name is required');
    const foodType = body.foodType === 'Veg' ? 'Veg' : 'Non-Veg';
    if (restaurant.pureVegRestaurant === true && foodType !== 'Veg') {
        throw new ValidationError('Pure veg restaurants can only use veg foods');
    }
    const { price, variants } = getAdminFoodCreatePricing(body);

    let categoryName = typeof body.categoryName === 'string' ? body.categoryName.trim() : '';
    if (!categoryName && typeof body.category === 'string') categoryName = body.category.trim();
    const { categoryId, categoryName: resolvedCategoryName } = await resolveAdminFoodCategory({
        categoryId: body.categoryId,
        categoryName,
        foodType,
        pureVegRestaurant: restaurant.pureVegRestaurant === true
    });

    const doc = new FoodItem({
        restaurantId,
        categoryId,
        categoryName: resolvedCategoryName,
        name,
        description: typeof body.description === 'string' ? body.description.trim() : '',
        price,
        variants,
        image: typeof body.image === 'string' ? body.image.trim() : '',
        foodType,
        isAvailable: body.isAvailable !== false,
        preparationTime: typeof body.preparationTime === 'string' ? body.preparationTime.trim() : '',
        ...timeSlotFromBody(body),
        approvalStatus: 'approved'
    });
    await doc.save();
    return doc.toObject();
}

export async function updateFood(id, body) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodItem.findById(id);
    if (!doc) return null;
    const restaurant = await FoodRestaurant.findById(doc.restaurantId)
        .select('pureVegRestaurant')
        .lean();
    if (!restaurant?._id) {
        throw new ValidationError('Restaurant not found');
    }
    if (body.name !== undefined) doc.name = String(body.name || '').trim();
    if (body.description !== undefined) doc.description = String(body.description || '').trim();
    const targetFoodType = body.foodType !== undefined ? (body.foodType === 'Veg' ? 'Veg' : 'Non-Veg') : (doc.foodType === 'Veg' ? 'Veg' : 'Non-Veg');
    if (restaurant.pureVegRestaurant === true && targetFoodType !== 'Veg') {
        throw new ValidationError('Pure veg restaurants can only use veg foods');
    }
    const pricingUpdate = getAdminFoodUpdatedPricing(doc.toObject(), body);
    if (pricingUpdate.price !== undefined) doc.price = pricingUpdate.price;
    if (pricingUpdate.variants !== undefined) doc.variants = pricingUpdate.variants;
    if (body.image !== undefined) {
        const nextImage = String(body.image || '').trim();
        if (nextImage !== doc.image) {
            await deleteFoodImageAsset({ publicId: doc.imagePublicId, url: doc.image });
            doc.image = nextImage;
            doc.imagePublicId = String(body.imagePublicId || '').trim();
        }
    }
    if (body.foodType !== undefined) doc.foodType = targetFoodType;
    if (body.isAvailable !== undefined) doc.isAvailable = body.isAvailable !== false;
    if (body.preparationTime !== undefined) doc.preparationTime = String(body.preparationTime || '').trim();
    doc.set(timeSlotFromBody(body));
    if (body.categoryId !== undefined || body.categoryName !== undefined || body.category !== undefined || body.foodType !== undefined) {
        const nextCategoryName = body.categoryName !== undefined
            ? String(body.categoryName || '').trim()
            : (body.category !== undefined ? String(body.category || '').trim() : doc.categoryName);
        const { categoryId, categoryName } = await resolveAdminFoodCategory({
            categoryId: body.categoryId !== undefined ? body.categoryId : doc.categoryId,
            categoryName: nextCategoryName,
            foodType: targetFoodType,
            pureVegRestaurant: restaurant.pureVegRestaurant === true
        });
        doc.categoryId = categoryId;
        doc.categoryName = categoryName;
    }
    await doc.save();
    return doc.toObject();
}

export async function deleteFood(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const existing = await FoodItem.findById(id).lean();
    if (!existing) return null;

    await deleteFoodImageAsset({
        publicId: existing.imagePublicId,
        url: existing.image,
    });
    await FoodItem.findByIdAndDelete(id);
    return { id };
}

/** Admin creates a restaurant (JSON body with image URLs already uploaded). Single API. */
export async function createRestaurantByAdmin(body) {
    const loc = body.location || {};
    const toStr = (v) => (v != null && v !== undefined ? String(v).trim() : '');
    const toUrl = (v) => (v && (typeof v === 'string' ? v : v.url)) ? (typeof v === 'string' ? v : v.url) : undefined;
    const coordinates = Array.isArray(loc.coordinates) ? loc.coordinates : [];
    const lngFromCoordinates = toFiniteNumber(coordinates[0]);
    const latFromCoordinates = toFiniteNumber(coordinates[1]);
    const latitude = toFiniteNumber(loc.latitude ?? latFromCoordinates);
    const longitude = toFiniteNumber(loc.longitude ?? lngFromCoordinates);
    const menuUrls = Array.isArray(body.menuImages)
        ? body.menuImages.map((m) => toUrl(m)).filter(Boolean)
        : [];

    const outletTimings = parseOutletTimingsInput(body.outletTimings)
        || legacyRestaurantToOutletTimings({
            openDays: Array.isArray(body.openDays) ? body.openDays : [],
            openingTime: normalizeRestaurantTime(body.openingTime) || '09:00',
            closingTime: normalizeRestaurantTime(body.closingTime) || '22:00',
        });

    const doc = {
        restaurantName: toStr(body.restaurantName) || toStr(body.name),
        ownerName: toStr(body.ownerName),
        ownerEmail: toStr(body.ownerEmail),
        ownerPhone: toStr(body.ownerPhone),
        primaryContactNumber: toStr(body.primaryContactNumber) || toStr(body.ownerPhone),
        dietaryType: (() => {
            const raw = String(body.dietaryType || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
            if (raw === 'veg' || raw === 'pure_veg') return 'veg';
            if (raw === 'mixed') return 'mixed';
            if (raw === 'non_veg' || raw === 'nonveg') return 'non_veg';
            if (body.pureVegRestaurant !== undefined) {
                return parseBooleanLike(body.pureVegRestaurant, 'pureVegRestaurant') ? 'veg' : 'non_veg';
            }
            return undefined;
        })(),
        pureVegRestaurant: (() => {
            const raw = String(body.dietaryType || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
            if (raw === 'veg' || raw === 'pure_veg') return true;
            if (raw === 'mixed' || raw === 'non_veg' || raw === 'nonveg') return false;
            return body.pureVegRestaurant !== undefined
                ? parseBooleanLike(body.pureVegRestaurant, 'pureVegRestaurant')
                : false;
        })(),
        addressLine1: toStr(loc.addressLine1),
        addressLine2: toStr(loc.addressLine2),
        area: toStr(loc.area),
        city: toStr(loc.city),
        state: toStr(loc.state),
        pincode: toStr(loc.pincode),
        landmark: toStr(loc.landmark),
        cuisines: Array.isArray(body.cuisines) ? body.cuisines : [],
        panNumber: toStr(body.panNumber),
        nameOnPan: toStr(body.nameOnPan),
        gstRegistered: Boolean(body.gstRegistered),
        gstNumber: toStr(body.gstNumber),
        gstLegalName: toStr(body.gstLegalName),
        gstAddress: toStr(body.gstAddress),
        fssaiNumber: toStr(body.fssaiNumber),
        fssaiExpiry: body.fssaiExpiry ? new Date(body.fssaiExpiry) : undefined,
        accountNumber: toStr(body.accountNumber),
        ifscCode: toStr(body.ifscCode),
        accountHolderName: toStr(body.accountHolderName),
        accountType: toStr(body.accountType),
        menuImages: menuUrls,
        profileImage: toUrl(body.profileImage),
        panImage: toUrl(body.panImage),
        gstImage: toUrl(body.gstImage),
        fssaiImage: toUrl(body.fssaiImage),
        ...(prepTimeFields(toStr(body.estimatedDeliveryTime)) ?? { estimatedDeliveryTime: toStr(body.estimatedDeliveryTime) }),
        featuredDish: toStr(body.featuredDish),
        featuredPrice: typeof body.featuredPrice === 'number' ? body.featuredPrice : (parseFloat(body.featuredPrice) || undefined),
        offer: toStr(body.offer),
        diningSettings: body.diningSettings && typeof body.diningSettings === 'object'
            ? {
                isEnabled: Boolean(body.diningSettings.isEnabled),
                maxGuests: Math.max(1, parseInt(body.diningSettings.maxGuests, 10) || 6),
                diningType: toStr(body.diningSettings.diningType) || 'family-dining'
            }
            : undefined,
        status: 'approved',
        approvedAt: new Date()
    };

    if (body.zoneId !== undefined) {
        const zoneId = String(body.zoneId || '').trim();
        if (!zoneId) {
            doc.zoneId = undefined;
        } else if (!mongoose.Types.ObjectId.isValid(zoneId)) {
            throw new ValidationError('Invalid zoneId');
        } else {
            doc.zoneId = new mongoose.Types.ObjectId(zoneId);
        }
    }

    if (latitude !== null && longitude !== null) {
        doc.location = {
            type: 'Point',
            coordinates: [longitude, latitude],
            latitude,
            longitude,
            formattedAddress: toStr(loc.formattedAddress || loc.address || loc.addressLine1),
            address: toStr(loc.address || loc.formattedAddress || loc.addressLine1),
            addressLine1: toStr(loc.addressLine1 || loc.formattedAddress || loc.address),
            addressLine2: toStr(loc.addressLine2),
            area: toStr(loc.area),
            city: toStr(loc.city),
            state: toStr(loc.state),
            pincode: toStr(loc.pincode || loc.zipCode || loc.postalCode),
            landmark: toStr(loc.landmark),
        };
    }

    // Outlet of an existing restaurant: shares that owner's login phone (the main restaurant's), so the
    // unique phone/email rules do not apply to it. Picking an outlet attaches to that outlet's main restaurant.
    const parentIdRaw = toStr(body.parentRestaurantId);
    if (parentIdRaw) {
        if (!mongoose.Types.ObjectId.isValid(parentIdRaw)) throw new ValidationError('Invalid main restaurant');
        let main = await FoodRestaurant.findById(parentIdRaw).select('ownerPhone ownerName parentRestaurantId').lean();
        if (main?.parentRestaurantId) main = await FoodRestaurant.findById(main.parentRestaurantId).select('ownerPhone ownerName').lean();
        if (!main) throw new ValidationError('Main restaurant not found');
        doc.parentRestaurantId = main._id;
        doc.ownerPhone = main.ownerPhone;
        doc.primaryContactNumber = doc.primaryContactNumber || main.ownerPhone;
        doc.ownerName = doc.ownerName || main.ownerName;
        doc.ownerEmail = undefined;
    }

    if (!doc.restaurantName || !doc.ownerName) {
        throw new ValidationError('Restaurant name and owner name are required');
    }
    if (!doc.ownerPhone && !doc.primaryContactNumber) {
        throw new ValidationError('Owner phone or primary contact number is required');
    }
    if (!doc.dietaryType) {
        throw new ValidationError('Restaurant type (veg / non_veg / mixed) is required');
    }
    if (!doc.zoneId) {
        throw new ValidationError('Service zone is required');
    }
    if (latitude === null || longitude === null) {
        throw new ValidationError('Restaurant map location (latitude/longitude) is required');
    }
    if (!toStr(loc.area) || !toStr(loc.city)) {
        throw new ValidationError('Area and city are required');
    }
    if (!/^\d{6}$/.test(toStr(loc.pincode))) {
        throw new ValidationError('Pincode must be exactly 6 digits');
    }
    if (!Array.isArray(body.cuisines) || body.cuisines.length === 0) {
        throw new ValidationError('At least one cuisine is required');
    }
    if (!toStr(body.estimatedDeliveryTime)) {
        throw new ValidationError('Estimated delivery time is required');
    }

    const restaurant = await createRestaurant(doc, { source: CREATION_SOURCE.ADMIN });
    const restaurantObject = restaurant.toObject ? restaurant.toObject() : restaurant;
    await upsertOutletTimingsForRestaurant(restaurantObject._id, outletTimings);
    const { outletTimings: savedOutletTimings } = await getOutletTimingsForRestaurant(restaurantObject._id);
    return { ...restaurantObject, outletTimings: savedOutletTimings };
}

export async function checkRestaurantPhoneForAdmin(phone) {
    return checkRestaurantPhoneAvailability(phone);
}

export async function checkRestaurantEmailForAdmin(email) {
    return checkRestaurantEmailAvailability(email);
}

export async function approveRestaurant(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;

    const existing = await FoodRestaurant.findById(id).select('status pendingProfile profileReviewStatus approvedAt').lean();
    if (!existing) return null;
    const isFirstApproval = !existing.approvedAt && existing.status !== 'approved';
    // Held before the status flips, so an incomplete restaurant is never visible even briefly.
    if (isFirstApproval) {
        const { holdIfIncomplete } = await import('../../../../core/verification/verification.service.js');
        await holdIfIncomplete('restaurant', id);
    }

    const now = new Date();
    const pendingMerge = mergePendingProfileIntoSet(existing.pendingProfile || {});
    const isProfileReviewOnly =
        existing.status === 'approved' && existing.profileReviewStatus === 'pending';

    const updated = await FoodRestaurant.findByIdAndUpdate(
        id,
        {
            $set: {
                status: 'approved',
                onboardingStatus: 'APPROVED',
                approvedAt: now,
                verifiedAt: now,
                rejectedAt: undefined,
                rejectionReason: undefined,
                adminRemarks: undefined,
                rejectionStep: undefined,
                pendingUpdateReason: undefined,
                ...pendingMerge,
            },
            $unset: {
                pendingProfile: 1,
                profileReviewStatus: 1,
            },
        },
        { new: true, runValidators: false }
    ).lean();

    if (updated && isFirstApproval && updated.plannedOutlets?.length) {
        try {
            const { createPlannedOutlets } = await import('../../restaurant/services/outlets.service.js');
            await createPlannedOutlets(updated._id);
        } catch (e) {
            console.error('Failed to create planned outlets:', e);
        }
    }

    if (updated) {
        try {
            const { notifyOwnersSafely } = await import('../../../../core/notifications/firebase.service.js');
            await notifyOwnersSafely(
                [{ ownerType: 'RESTAURANT', ownerId: updated._id }],
                {
                    title: isProfileReviewOnly ? 'Profile Update Approved' : 'Congratulations! 🎉',
                    body: isProfileReviewOnly
                        ? `Your profile changes for "${updated.restaurantName}" have been approved and are now live.`
                        : updated.docsHold
                        ? `"${updated.restaurantName}" is approved. You can log in and add items; customers will see you once your pending documents are uploaded and verified.`
                        : `Your restaurant "${updated.restaurantName}" has been approved. You can now start receiving orders!`,
                    image: updated.profileImage || 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                    data: {
                        type: isProfileReviewOnly ? 'restaurant_profile_approved' : 'restaurant_approved',
                        restaurantId: String(updated._id)
                    }
                }
            );
        } catch (e) {
            console.error('Failed to send restaurant approval notification:', e);
        }
    }
    return updated;
}

export async function rejectRestaurant(id, reason, rejectionStep = 1) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;

    const existing = await FoodRestaurant.findById(id).select('status profileReviewStatus restaurantName').lean();
    if (!existing) return null;

    const isProfileReviewOnly =
        existing.status === 'approved' && existing.profileReviewStatus === 'pending';

    if (isProfileReviewOnly) {
        const updated = await FoodRestaurant.findByIdAndUpdate(
            id,
            {
                $unset: {
                    pendingProfile: 1,
                    profileReviewStatus: 1,
                    pendingUpdateReason: 1,
                },
                $set: {
                    adminRemarks: typeof reason === 'string' ? reason.trim() : undefined,
                },
            },
            { new: true, runValidators: false }
        ).lean();

        if (updated) {
            try {
                const { notifyOwnersSafely } = await import('../../../../core/notifications/firebase.service.js');
                await notifyOwnersSafely(
                    [{ ownerType: 'RESTAURANT', ownerId: updated._id }],
                    {
                        title: 'Profile Update Rejected',
                        body: `Your profile changes for "${updated.restaurantName}" were not approved.${reason ? ` Reason: ${reason}` : ''}`,
                        image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                        data: {
                            type: 'restaurant_profile_rejected',
                            restaurantId: String(updated._id),
                            reason: reason || ''
                        }
                    }
                );
            } catch (e) {
                console.error('Failed to send restaurant profile rejection notification:', e);
            }
        }
        return updated;
    }

    const step = Math.min(3, Math.max(1, Number(rejectionStep) || 1));
    const remarks = typeof reason === 'string' ? reason.trim() : undefined;
    const updated = await FoodRestaurant.findByIdAndUpdate(
        id,
        {
            $set: {
                status: 'rejected',
                onboardingStatus: 'REJECTED',
                rejectedAt: new Date(),
                rejectionReason: remarks,
                adminRemarks: remarks,
                rejectionStep: step,
                currentStep: step,
                approvedAt: null,
                pendingUpdateReason: undefined
            },
            $unset: {
                pendingProfile: 1,
                profileReviewStatus: 1,
            },
        },
        { new: true, runValidators: false }
    ).lean();

    if (updated) {
        try {
            const { notifyOwnersSafely } = await import('../../../../core/notifications/firebase.service.js');
            await notifyOwnersSafely(
                [{ ownerType: 'RESTAURANT', ownerId: updated._id }],
                {
                    title: 'Update on Registration Ã°Å¸â€œâ€¹',
                    body: `Your restaurant registration for "${updated.restaurantName}" has been rejected. Reason: ${reason || 'Incomplete documents'}.`,
                    image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                    data: {
                        type: 'restaurant_rejected',
                        restaurantId: String(updated._id),
                        reason: reason || ''
                    }
                }
            );
        } catch (e) {
            console.error('Failed to send restaurant rejection notification:', e);
        }
    }
    return updated;
}

export async function deleteRestaurant(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const restaurantId = new mongoose.Types.ObjectId(id);

    const restaurant = await FoodRestaurant.findById(restaurantId).lean();
    if (!restaurant) return null;

    const [foodItems, categories] = await Promise.all([
        FoodItem.find({ restaurantId }).select('image imagePublicId').lean(),
        FoodCategory.find({ restaurantId }).select('image imagePublicId').lean(),
    ]);

    const assets = [
        ...collectImageAssetsFromRestaurant(restaurant),
        ...foodItems.map((item) => ({ url: item.image, publicId: item.imagePublicId })),
        ...categories.map((category) => ({ url: category.image, publicId: category.imagePublicId })),
    ];
    await deleteCollectedImageAssets(assets);

    await Promise.all([
        FoodItem.deleteMany({ restaurantId }),
        FoodAddon.deleteMany({ restaurantId }),
        FoodCategory.deleteMany({ restaurantId }),
        FoodRestaurantCommission.deleteMany({ restaurantId }),
        FoodRestaurantWithdrawal.deleteMany({ restaurantId }),
        FoodRestaurantSupportTicket.deleteMany({ restaurantId }),
        FoodOffer.deleteMany({ restaurantId, restaurantScope: 'selected' }),
        FoodRestaurant.findByIdAndDelete(restaurantId),
    ]);

    return { id: restaurantId };
}

// ----- Offers & Coupons -----
export async function getAllOffers(_query = {}) {
    const list = await FoodOffer.find({ isDeleted: { $ne: true } })
        .sort({ createdAt: -1 })
        .populate({ path: 'restaurantId', select: 'restaurantName' })
        .lean();

    const offers = list.map((o, index) => {
        const now = Date.now();
        const endTs = o.endDate ? new Date(o.endDate).getTime() : null;
        const isExpired = Boolean(endTs && now >= endTs);
        const restaurantName =
            o.restaurantScope === 'selected'
                ? (o.restaurantId?.restaurantName || 'Selected Restaurant')
                : 'All Restaurants';

        const discountPercentage = o.discountType === 'percentage' ? Number(o.discountValue) : 0;

        const originalPrice = o.discountType === 'flat-price' ? Number(o.discountValue) : 0;
        const discountedPrice = 0;

        return {
            sl: index + 1,
            offerId: String(o._id),
            dishId: 'all',
            restaurantName,
            dishName: 'All Items',
            couponCode: o.couponCode,
            customerGroup: o.customerScope === 'first-time' ? 'new' : 'all',
            customerScope: o.customerScope || 'all',
            discountType: o.discountType,
            discountValue: Number(o.discountValue) || 0,
            discountPercentage,
            originalPrice,
            discountedPrice,
            status: isExpired ? 'inactive' : (o.status || 'active'),
            approvalStatus: o.approvalStatus || (o.createdBy === 'restaurant' ? 'pending' : 'approved'),
            showInCart: o.showInCart !== false,
            endDate: o.endDate || null,
            // Additional info for admin UI (backward compatible)
            minOrderValue: o.minOrderValue ?? 0,
            maxDiscount: o.maxDiscount ?? null,
            usageLimit: o.usageLimit ?? null,
            usedCount: o.usedCount ?? 0,
            restaurantScope: o.restaurantScope,
            restaurantId: o.restaurantId ? String(o.restaurantId._id || o.restaurantId) : '',
            startDate: o.startDate || null,
            perUserLimit: o.perUserLimit ?? null,
            isFirstOrderOnly: o.isFirstOrderOnly ?? false,
            createdBy: o.createdBy || 'admin',
            createdByType: getCreatedByType(o),
            couponCategory: o.couponCategory || 'normal',
            totalDiscount: o.totalDiscount ?? 0,
            platformSubsidy: o.platformSubsidy ?? 0,
            rejectionReason: o.rejectionReason || '',
            rejectedAt: o.rejectedAt || null,
            pausedBy: o.pausedBy || null,
            activeDays: o.activeDays || [],
            activeFromTime: o.activeFromTime || '',
            activeToTime: o.activeToTime || '',
            newToRestaurantOnly: o.newToRestaurantOnly ?? false,
        };
    });

    const stats = {
        total: offers.length,
        pending: offers.filter((o) => o.approvalStatus === 'pending').length,
        approved: offers.filter((o) => o.approvalStatus === 'approved').length,
        rejected: offers.filter((o) => o.approvalStatus === 'rejected').length,
        active: offers.filter((o) => o.approvalStatus === 'approved' && o.status === 'active').length,
        totalRedemptions: offers.reduce((sum, o) => sum + Number(o.usedCount || 0), 0),
    };

    return { offers, stats };
}

export async function createAdminOffer(body, adminId) {
    const existing = await FoodOffer.findOne({ couponCode: body.couponCode }).lean();
    if (existing) {
        throw new ValidationError('Coupon code already exists');
    }

    const isFreeDelivery = body.couponCategory === COUPON_CATEGORY.FREE_DELIVERY;
    const doc = await FoodOffer.create({
        couponCode: body.couponCode,
        discountType: isFreeDelivery ? 'flat-price' : body.discountType,
        discountValue: isFreeDelivery ? 0 : body.discountValue,
        customerScope: body.customerScope,
        restaurantScope: body.restaurantScope,
        restaurantId: body.restaurantScope === 'selected' ? body.restaurantId : undefined,
        restaurantIds: body.restaurantIds,
        minOrderValue: body.minOrderValue ?? 0,
        maxDiscount: isFreeDelivery ? null : (body.maxDiscount ?? null),
        usageLimit: body.usageLimit ?? null,
        perUserLimit: body.perUserLimit ?? null,
        startDate: body.startDate,
        isFirstOrderOnly: body.isFirstOrderOnly ?? false,
        endDate: body.endDate,
        name: body.name,
        description: body.description,
        banner: body.banner,
        terms: body.terms,
        couponCategory: body.couponCategory || COUPON_CATEGORY.NORMAL,
        isGlobal: body.restaurantScope === 'all',
        approvalStatus: 'approved',
        status: (body.endDate && new Date(body.endDate).getTime() < Date.now()) ? 'inactive' : 'active',
        showInCart: true,
        createdBy: 'admin',
        createdById: adminId || undefined,
    });

    if (doc.restaurantScope === 'selected' && doc.restaurantId) {
        try {
            const { notifyOwnersSafely } = await import('../../../../core/notifications/firebase.service.js');
            await notifyOwnersSafely(
                [{ ownerType: 'RESTAURANT', ownerId: doc.restaurantId }],
                {
                    title: 'New Campaign Invitation! Ã°Å¸â€œÂ¢',
                    body: `You have been invited to join a new campaign: "${doc.couponCode}". Check it out now!`,
                    image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                    data: {
                        type: 'campaign_invitation',
                        offerId: String(doc._id),
                        couponCode: doc.couponCode
                    }
                }
            );
        } catch (e) {
            console.error('Failed to send campaign invitation notification:', e);
        }
    }

    logOfferAction('created', { offerId: String(doc._id), couponCode: doc.couponCode, createdBy: 'admin' });
    return doc.toObject();
}

export async function updateAdminOffer(id, body, adminId) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;

    const existing = await FoodOffer.findById(id).lean();
    if (!existing) return null;

    if (body.couponCode) {
        const duplicate = await FoodOffer.findOne({
            couponCode: body.couponCode,
            _id: { $ne: id },
        }).lean();
        if (duplicate) {
            throw new ValidationError('Coupon code already exists');
        }
    }

    const updateFields = buildAdminOfferUpdate(existing, body, adminId);
    const isRestaurantCoupon = getCreatedByType(existing) === 'restaurant';

    if (body.status) {
        updateFields.status = body.status;
        if (body.status === 'paused') {
            updateFields.pausedBy = 'admin';
        } else if (body.status === 'active') {
            updateFields.pausedBy = null;
        }
    }

    if (!isRestaurantCoupon && !body.status) {
        const endTs = body.endDate
            ? new Date(body.endDate).getTime()
            : (existing.endDate ? new Date(existing.endDate).getTime() : null);
        const isExpired = Boolean(endTs && endTs < Date.now());
        // Admin-created coupons stay auto-approved; only expire when end date has passed.
        updateFields.status = isExpired ? 'inactive' : 'active';
        updateFields.approvalStatus = 'approved';
        updateFields.rejectionReason = '';
        updateFields.rejectedAt = null;
    }

    const updated = await FoodOffer.findByIdAndUpdate(
        id,
        { $set: updateFields },
        { new: true }
    ).lean();

    logOfferAction('edited', {
        offerId: id,
        editedBy: 'admin',
        restaurantCoupon: isRestaurantCoupon,
        fields: Object.keys(updateFields),
    });

    return updated;
}

export async function approveAdminOffer(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const existing = await FoodOffer.findById(id).lean();
    if (!existing) return null;
    const endTs = existing.endDate ? new Date(existing.endDate).getTime() : null;
    const isExpired = Boolean(endTs && endTs <= Date.now());
    const updated = await FoodOffer.findByIdAndUpdate(
        id,
        {
            $set: {
                approvalStatus: 'approved',
                status: isExpired ? 'inactive' : 'active',
                rejectionReason: '',
                rejectedAt: null,
                pausedBy: null,
            },
        },
        { new: true }
    ).lean();
    return updated;
}

export async function rejectAdminOffer(id, reason) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const rejectionReason = String(reason || '').trim();
    if (!rejectionReason) {
        throw new ValidationError('Rejection reason is required');
    }
    const updated = await FoodOffer.findByIdAndUpdate(
        id,
        {
            $set: {
                approvalStatus: 'rejected',
                status: 'inactive',
                rejectionReason,
                rejectedAt: new Date(),
            },
        },
        { new: true }
    ).lean();
    return updated;
}

export async function updateAdminOfferCartVisibility(offerId, itemId, showInCart) {
    if (!offerId || !mongoose.Types.ObjectId.isValid(offerId)) return null;
    if (!itemId) return null;
    const updated = await FoodOffer.findByIdAndUpdate(
        offerId,
        { $set: { showInCart: Boolean(showInCart) } },
        { new: true }
    ).lean();
    return updated;
}

export async function deleteAdminOffer(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const deleted = await FoodOffer.findByIdAndUpdate(
        id,
        { $set: { isDeleted: true, status: 'inactive' } },
        { new: true }
    ).lean();
    if (!deleted) return null;
    logOfferAction('deleted', { offerId: id, deletedBy: 'admin' });
    return { id };
}

export async function getAdminOfferAnalytics(offerId) {
    return getOfferAnalytics(offerId);
}

export async function getAdminOfferUsageHistory(offerId, query = {}) {
    return getOfferUsageHistory(offerId, {
        page: Number(query.page) || 1,
        limit: Number(query.limit) || 20,
    });
}

export async function expireExpiredOffers() {
    const now = new Date();
    await FoodOffer.updateMany(
        { status: 'active', endDate: { $lte: now } },
        { $set: { status: 'inactive' } }
    );
}
// ----- Delivery join requests -----
export async function getDeliveryJoinRequests(query) {
    const { getJoinRequests, ONBOARDING_SERVICES } = await import('../../../../core/identity/driverOnboardingAdmin.service.js');
    const { service: svcParam, ...rest } = query || {};
    if (String(svcParam) === 'all') {
        // One row per driver: everyone who is in this state (pending / denied) for at least one service.
        const merged = new Map();
        for (const s of ONBOARDING_SERVICES) {
            for (const row of (await getJoinRequests(s, rest)).requests) {
                if (!merged.has(String(row.identityId))) merged.set(String(row.identityId), row);
            }
        }
        return { requests: [...merged.values()].map((row, i) => ({ ...row, sl: i + 1, service: 'all' })) };
    }
    const svc = svcParam && ONBOARDING_SERVICES.includes(String(svcParam)) ? String(svcParam) : 'food';
    return getJoinRequests(svc, rest);
}

export function getDeliveryWalletsStub() {
    return {
        wallets: [],
        pagination: { page: 1, limit: 100, total: 0, pages: 0 }
    };
}

// ----- Support tickets -----
export async function getSupportTicketStats() {
    const [open, inProgress, resolved, closed] = await Promise.all([
        DeliverySupportTicket.countDocuments({ status: 'open' }),
        DeliverySupportTicket.countDocuments({ status: 'in_progress' }),
        DeliverySupportTicket.countDocuments({ status: 'resolved' }),
        DeliverySupportTicket.countDocuments({ status: 'closed' })
    ]);
    return {
        total: open + inProgress + resolved + closed,
        open,
        inProgress,
        resolved,
        closed
    };
}

export async function getDeliverySupportTickets(query = {}) {
    const { status, priority, search, page = 1, limit = 100 } = query;
    const filter = {};
    if (status && String(status).trim()) filter.status = String(status).trim();
    if (priority && String(priority).trim()) filter.priority = String(priority).trim();
    if (search && typeof search === 'string' && search.trim()) {
        const term = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [
            { subject: { $regex: term, $options: 'i' } },
            { description: { $regex: term, $options: 'i' } },
            { ticketId: { $regex: term, $options: 'i' } }
        ];
    }

    const skip = Math.max(0, (Number(page) || 1) - 1) * Math.max(1, Math.min(500, Number(limit) || 100));
    const limitNum = Math.max(1, Math.min(500, Number(limit) || 100));

    const [list, total] = await Promise.all([
        DeliverySupportTicket.find(filter)
            .populate('deliveryPartnerId', 'name phone email')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum)
            .lean(),
        DeliverySupportTicket.countDocuments(filter)
    ]);

    const tickets = list.map((t) => ({
        _id: t._id,
        ticketId: t.ticketId,
        subject: t.subject,
        description: t.description,
        category: t.category,
        priority: t.priority,
        status: t.status,
        adminResponse: t.adminResponse,
        respondedAt: t.respondedAt,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        deliveryPartner: t.deliveryPartnerId
            ? {
                _id: t.deliveryPartnerId._id,
                name: t.deliveryPartnerId.name || '',
                phone: t.deliveryPartnerId.phone || '',
                email: t.deliveryPartnerId.email || ''
            }
            : null
    }));

    return {
        tickets,
        pagination: {
            page: Number(page) || 1,
            limit: limitNum,
            total,
            pages: Math.ceil(total / limitNum) || 1
        }
    };
}

export async function updateDeliverySupportTicket(id, body = {}) {
    const ticket = await DeliverySupportTicket.findById(id);
    if (!ticket) return null;
    const { status, adminResponse } = body || {};
    if (status !== undefined) {
        const allowed = ['open', 'in_progress', 'resolved', 'closed'];
        if (allowed.includes(String(status))) ticket.status = String(status);
    }
    if (adminResponse !== undefined) {
        ticket.adminResponse = typeof adminResponse === 'string' ? adminResponse.trim() : '';
        if (ticket.adminResponse) ticket.respondedAt = new Date();
    }
    await ticket.save();
    return ticket.toObject();
}

// ----- Delivery partners (approved list) -----
export async function getDeliveryPartners(query) {
    const { page = 1, limit = 30, search, service } = query;
    const filter = { status: 'approved' };
    // Only riders who applied for this service (food / quickCommerce / taxi).
    if (['food', 'quickCommerce', 'taxi'].includes(String(service))) {
        filter.identityId = { $in: await BuddyIdentity.find({ onboardingServices: String(service) }).distinct('_id') };
    }
    if (search && typeof search === 'string' && search.trim()) {
        const term = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [
            { name: { $regex: term, $options: 'i' } },
            { phone: { $regex: term, $options: 'i' } },
            { email: { $regex: term, $options: 'i' } },
            { city: { $regex: term, $options: 'i' } },
            { state: { $regex: term, $options: 'i' } }
        ];
    }

    const { classifyDocs } = await import('../../../../core/verification/verification.service.js');
    const docs = await classifyDocs('driver', { ...filter });
    if (['complete', 'pending', 'hold'].includes(String(query.docs))) filter._id = { $in: docs.idsWith(String(query.docs)) };

    const skip = Math.max(0, (Number(page) || 1) - 1) * Math.max(1, Math.min(100, Number(limit) || 30));
    const limitNum = Math.max(1, Math.min(100, Number(limit) || 30));

    const [list, total] = await Promise.all([
        FoodDeliveryPartner.find(filter)
            .select('identityId name email phone city state address vehicleType status isActive availabilityStatus lastLocation lastLat lastLng lastLocationAt profilePhoto')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum)
            .lean(),
        FoodDeliveryPartner.countDocuments(filter)
    ]);

    // Fetch total orders for these partners in real-time
    const partnerIds = list.map((p) => p._id);
    const orderCounts = await FoodOrder.aggregate([
        {
            $match: {
                'dispatch.deliveryPartnerId': { $in: partnerIds },
                orderStatus: 'delivered'
            }
        },
        {
            $group: {
                _id: '$dispatch.deliveryPartnerId',
                count: { $sum: 1 }
            }
        }
    ]);

    const countsMap = new Map(
        (orderCounts || []).map((c) => [String(c._id), c.count])
    );

    // Which services each rider has, and whether each is approved / pending / rejected.
    const { getEffectiveServiceStatus, ONBOARDING_SERVICES } = await import('../../../../core/identity/driverOnboardingAdmin.service.js');
    const identities = await BuddyIdentity.find({ _id: { $in: list.map((p) => p.identityId).filter(Boolean) } })
        .select('onboardingServices serviceStatuses isActive').lean();
    const identityById = new Map(identities.map((i) => [String(i._id), i]));
    const servicesOf = (doc) => {
        const identity = identityById.get(String(doc.identityId));
        if (!identity) return [];
        return ONBOARDING_SERVICES
            .map((s) => ({ service: s, status: getEffectiveServiceStatus(identity, s, doc).status }))
            .filter((x) => x.status !== 'not_enabled');
    };

    const deliveryPartners = list.map((doc, index) => ({
        _id: doc._id,
        services: servicesOf(doc),
        sl: skip + index + 1,
        name: doc.name || '',
        email: doc.email || '',
        phone: doc.phone || '',
        deliveryId: doc._id ? `DP-${doc._id.toString().slice(-8).toUpperCase()}` : null,
        zone: doc.city || doc.state || doc.address || '',
        vehicleType: doc.vehicleType || '',
        status: doc.status,
        isActive: doc.isActive !== false && identityById.get(String(doc.identityId))?.isActive !== false,
        docStatus: docs.byId.get(String(doc._id))?.status,
        missingDocs: docs.byId.get(String(doc._id))?.missing,
        availabilityStatus: doc.availabilityStatus || 'offline',
        lastLocation: doc.lastLocation,
        lastLat: doc.lastLat,
        lastLng: doc.lastLng,
        lastLocationAt: doc.lastLocationAt,
        totalOrders: countsMap.get(String(doc._id)) || 0,
        profilePhoto: doc.profilePhoto || null,
        profileImage: doc.profilePhoto ? { url: doc.profilePhoto } : null
    }));

    return {
        deliveryPartners,
        docCounts: docs.counts,
        pagination: {
            page: Number(page) || 1,
            limit: limitNum,
            total,
            pages: Math.ceil(total / limitNum) || 1
        }
    };
}

// ----- Delivery partner bonus (admin) -----
function generateBonusTransactionId() {
    const n = Date.now().toString(36).slice(-6).toUpperCase();
    const r = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `BON-${n}${r}`;
}

export async function getDeliveryPartnerBonusTransactions(query = {}) {
    const { page = 1, limit = 1000, search } = query;
    const filter = {};

    // For search (name/phone/email/transactionId) we do a two-step lookup to keep it simple.
    if (search && typeof search === 'string' && search.trim()) {
        const term = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const partnerIds = await FoodDeliveryPartner.find({
            $or: [
                { name: { $regex: term, $options: 'i' } },
                { phone: { $regex: term, $options: 'i' } },
                { email: { $regex: term, $options: 'i' } }
            ]
        }).select('_id').lean();
        filter.$or = [
            { transactionId: { $regex: term, $options: 'i' } },
            { deliveryPartnerId: { $in: partnerIds.map((p) => p._id) } }
        ];
    }

    const skip = Math.max(0, (Number(page) || 1) - 1) * Math.max(1, Math.min(1000, Number(limit) || 100));
    const limitNum = Math.max(1, Math.min(1000, Number(limit) || 100));

    const [list, total] = await Promise.all([
        DeliveryBonusTransaction.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum)
            .populate({ path: 'deliveryPartnerId', select: 'name phone email' })
            .lean(),
        DeliveryBonusTransaction.countDocuments(filter)
    ]);

    const transactions = list.map((t, index) => {
        const partner = t.deliveryPartnerId;
        const partnerId = partner?._id ? String(partner._id) : null;
        return {
            sl: skip + index + 1,
            transactionId: t.transactionId,
            deliveryPartnerId: partnerId,
            deliveryId: partnerId ? `DP-${partnerId.slice(-8).toUpperCase()}` : null,
            deliveryman: partner?.name || '',
            amount: t.amount,
            bonus: t.amount, // legacy compatibility
            reference: t.reference || '',
            createdAt: t.createdAt
        };
    });

    return {
        transactions,
        pagination: {
            page: Number(page) || 1,
            limit: limitNum,
            total,
            pages: Math.ceil(total / limitNum) || 1
        }
    };
}

export async function addDeliveryPartnerBonus(body, adminUser) {
    const partner = await FoodDeliveryPartner.findById(body.deliveryPartnerId).lean();
    if (!partner) {
        throw new ValidationError('Delivery partner not found');
    }
    if (partner.status !== 'approved') {
        throw new ValidationError('Delivery partner must be approved');
    }

    let transactionId = generateBonusTransactionId();
    let exists = await DeliveryBonusTransaction.findOne({ transactionId }).lean();
    while (exists) {
        transactionId = generateBonusTransactionId();
        exists = await DeliveryBonusTransaction.findOne({ transactionId }).lean();
    }

    const created = await DeliveryBonusTransaction.create({
        deliveryPartnerId: body.deliveryPartnerId,
        transactionId,
        amount: body.amount,
        reference: body.reference || '',
        createdByAdminId: adminUser?._id
    });

    try {
        const { notifyOwnerSafely } = await import('../../../../core/notifications/firebase.service.js');
        await notifyOwnerSafely(
            { ownerType: 'DELIVERY_PARTNER', ownerId: body.deliveryPartnerId },
            {
                title: 'Bonus Credited! Ã°Å¸Å½Å ',
                body: `You have received a bonus of \u20B9${body.amount}. ${body.reference || 'Great job!'}`,
                image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                data: {
                    type: 'bonus_credited',
                    amount: String(body.amount),
                    transactionId: created.transactionId
                }
            }
        );
    } catch (e) {
        console.error('Failed to send bonus notification:', e);
    }

    return created.toObject();
}

// ----- Delivery Earnings (admin) -----
export async function getDeliveryEarnings(query = {}) {
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const limit = Math.max(1, Math.min(1000, parseInt(query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const filter = {
        'dispatch.deliveryPartnerId': { $ne: null }
    };

    // Date range filters
    const createdAtFilter = {};
    if (query.fromDate) {
        const from = new Date(query.fromDate);
        if (!Number.isNaN(from.getTime())) {
            from.setHours(0, 0, 0, 0);
            createdAtFilter.$gte = from;
        }
    }
    if (query.toDate) {
        const to = new Date(query.toDate);
        if (!Number.isNaN(to.getTime())) {
            to.setHours(23, 59, 59, 999);
            createdAtFilter.$lte = to;
        }
    }

    // Period filters (only when explicit date range is not provided)
    if (!createdAtFilter.$gte && !createdAtFilter.$lte) {
        const period = String(query.period || 'all').trim().toLowerCase();
        const now = new Date();
        if (period === 'today') {
            const start = new Date(now);
            start.setHours(0, 0, 0, 0);
            const end = new Date(now);
            end.setHours(23, 59, 59, 999);
            createdAtFilter.$gte = start;
            createdAtFilter.$lte = end;
        } else if (period === 'week') {
            const start = new Date(now);
            start.setHours(0, 0, 0, 0);
            start.setDate(start.getDate() - start.getDay()); // Sunday
            const end = new Date(start);
            end.setDate(start.getDate() + 6);
            end.setHours(23, 59, 59, 999);
            createdAtFilter.$gte = start;
            createdAtFilter.$lte = end;
        } else if (period === 'month') {
            const start = new Date(now.getFullYear(), now.getMonth(), 1);
            start.setHours(0, 0, 0, 0);
            const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
            end.setHours(23, 59, 59, 999);
            createdAtFilter.$gte = start;
            createdAtFilter.$lte = end;
        }
    }

    if (createdAtFilter.$gte || createdAtFilter.$lte) {
        filter.createdAt = createdAtFilter;
    }

    if (query.deliveryPartnerId && mongoose.Types.ObjectId.isValid(query.deliveryPartnerId)) {
        filter['dispatch.deliveryPartnerId'] = new mongoose.Types.ObjectId(query.deliveryPartnerId);
    }

    const search = String(query.search || '').trim();
    if (search) {
        const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

        const [partners, restaurants] = await Promise.all([
            FoodDeliveryPartner.find({
                $or: [{ name: regex }, { phone: regex }, { email: regex }]
            }).select('_id').lean(),
            FoodRestaurant.find({
                $or: [{ restaurantName: regex }, { name: regex }]
            }).select('_id').lean()
        ]);

        const partnerIds = partners.map((p) => p._id);
        const restaurantIds = restaurants.map((r) => r._id);

        filter.$or = [
            { orderId: regex },
            { 'dispatch.deliveryPartnerId': { $in: partnerIds } },
            { restaurantId: { $in: restaurantIds } }
        ];
    }

    const [orders, total, earningsAgg, distinctPartners] = await Promise.all([
        FoodOrder.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .select('orderId orderStatus createdAt pricing riderEarning deliveryPartnerSettlement dispatch.deliveryPartnerId restaurantId')
            .populate({ path: 'dispatch.deliveryPartnerId', select: 'name phone' })
            .populate({ path: 'restaurantId', select: 'restaurantName name' })
            .lean(),
        FoodOrder.countDocuments(filter),
        FoodOrder.aggregate([
            { $match: filter },
            {
                $group: {
                    _id: null,
                    totalEarnings: {
                        $sum: {
                            $ifNull: [
                                '$riderEarning',
                                {
                                    $ifNull: [
                                        '$deliveryPartnerSettlement',
                                        { $ifNull: ['$pricing.deliveryFee', 0] }
                                    ]
                                }
                            ]
                        }
                    },
                    totalOrders: { $sum: 1 }
                }
            }
        ]),
        FoodOrder.distinct('dispatch.deliveryPartnerId', filter)
    ]);

    const earnings = orders.map((order) => {
        const partner = order?.dispatch?.deliveryPartnerId;
        const amount = Number(
            order?.riderEarning ??
            order?.deliveryPartnerSettlement ??
            order?.pricing?.deliveryFee ??
            0
        ) || 0;

        return {
            transactionId: String(order._id),
            orderId: order.orderId || 'N/A',
            deliveryPartnerId: partner?._id ? String(partner._id) : null,
            deliveryPartnerName: partner?.name || 'N/A',
            deliveryPartnerPhone: partner?.phone || 'N/A',
            restaurantName: order?.restaurantId?.restaurantName || order?.restaurantId?.name || 'N/A',
            amount,
            orderTotal: Number(order?.pricing?.total || 0) || 0,
            deliveryFee: Number(order?.pricing?.deliveryFee || 0) || 0,
            orderStatus: order?.orderStatus || 'N/A',
            createdAt: order?.createdAt || null
        };
    });

    const agg = earningsAgg?.[0] || {};
    const totalDeliveryPartners = (distinctPartners || []).filter(Boolean).length;

    return {
        earnings,
        summary: {
            totalDeliveryPartners,
            totalEarnings: Number(agg.totalEarnings || 0),
            totalOrders: Number(agg.totalOrders || 0)
        },
        pagination: {
            page,
            limit,
            total,
            pages: Math.ceil(total / limit) || 1
        }
    };
}

function buildCreatedAtFilterFromQuery(query = {}) {
    const createdAtFilter = {};
    if (query.fromDate) {
        const from = new Date(query.fromDate);
        if (!Number.isNaN(from.getTime())) {
            from.setHours(0, 0, 0, 0);
            createdAtFilter.$gte = from;
        }
    }
    if (query.toDate) {
        const to = new Date(query.toDate);
        if (!Number.isNaN(to.getTime())) {
            to.setHours(23, 59, 59, 999);
            createdAtFilter.$lte = to;
        }
    }

    if (!createdAtFilter.$gte && !createdAtFilter.$lte) {
        const period = String(query.period || 'all').trim().toLowerCase();
        const now = new Date();
        if (period === 'today') {
            const start = new Date(now);
            start.setHours(0, 0, 0, 0);
            const end = new Date(now);
            end.setHours(23, 59, 59, 999);
            createdAtFilter.$gte = start;
            createdAtFilter.$lte = end;
        } else if (period === 'week') {
            const start = new Date(now);
            start.setHours(0, 0, 0, 0);
            start.setDate(start.getDate() - start.getDay());
            const end = new Date(start);
            end.setDate(start.getDate() + 6);
            end.setHours(23, 59, 59, 999);
            createdAtFilter.$gte = start;
            createdAtFilter.$lte = end;
        } else if (period === 'month') {
            const start = new Date(now.getFullYear(), now.getMonth(), 1);
            start.setHours(0, 0, 0, 0);
            const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
            end.setHours(23, 59, 59, 999);
            createdAtFilter.$gte = start;
            createdAtFilter.$lte = end;
        }
    }

    return createdAtFilter;
}

function buildAdminRevenueSources(order = {}) {
    const sb = order.settlementBreakdown && typeof order.settlementBreakdown === 'object'
        ? order.settlementBreakdown
        : {};
    const platform = sb.platform || {};
    const driver = sb.driver || {};
    const speed = sb.speed || {};
    const feeBreakdown = order.pricing?.deliveryFeeBreakdown || {};
    const partner = order.dispatch?.deliveryPartnerId;
    const employmentType = String(
        driver.employmentType ||
        partner?.employmentType ||
        'per_order',
    ).toLowerCase();
    const isSalary = employmentType === 'salary';

    const platformFee = Number(
        platform.platformFee ?? order.platformRevenue?.platformFee ?? order.pricing?.platformFee ?? 0,
    ) || 0;
    const restaurantCommission = Number(
        platform.restaurantCommission ??
        order.platformRevenue?.commission ??
        order.pricing?.restaurantCommission ??
        0,
    ) || 0;
    const deliveryMarginBase = Number(
        platform.deliveryMarginBase ?? feeBreakdown.deliveryMarginBase ?? 0,
    ) || 0;
    const speedShareAdmin = Math.max(
        0,
        Number(platform.speedShare ?? speed.admin ?? feeBreakdown.speedShareAdmin ?? 0) || 0,
    );
    const deliveryFee = Number(order.pricing?.deliveryFee ?? 0) || 0;
    const riderDeserved = Number(
        feeBreakdown.riderFee ??
        driver.payout ??
        order.riderEarning ??
        0,
    ) || 0;
    const salaryReclaim = isSalary
        ? Math.max(
            0,
            Number(platform.salaryReclaim ?? riderDeserved ?? 0) || 0,
        )
        : 0;
    const freeDeliverySubsidy = Number(
        platform.freeDeliverySubsidy ?? order.pricing?.platformSubsidy ?? 0,
    ) || 0;
    const adminCouponDiscount = Number(platform.adminCouponDiscount ?? 0) || 0;
    const negativeSpeedBear = Math.max(
        0,
        Number(platform.negativeSpeedBear ?? 0) || 0,
    );
    const riderPayout = isSalary
        ? 0
        : Math.max(0, Number(driver.payout ?? order.riderEarning ?? 0) || 0);
    const adminEarning = Number(platform.netProfit ?? order.platformProfit ?? 0) || 0;

    // Salary: full customer delivery charge stays with admin. Per-order: only margin + admin speed share.
    const deliveryChargeToAdmin = isSalary
        ? deliveryFee
        : Number((deliveryMarginBase + speedShareAdmin).toFixed(2));

    return {
        employmentType: isSalary ? 'salary' : 'per_order',
        isSalary,
        adminEarning,
        riderPayout,
        riderDeserved: isSalary ? 0 : riderPayout,
        deliveryFee,
        sources: {
            platformFee,
            restaurantCommission,
            deliveryMarginBase,
            speedShareAdmin,
            salaryReclaim,
            deliveryChargeToAdmin,
            freeDeliverySubsidy,
            adminCouponDiscount,
            negativeSpeedBear,
            distanceSlabUserCharge: Number(feeBreakdown.userCharge ?? feeBreakdown.baseFee ?? 0) || 0,
            distanceSlabDeliveryBoyFee: Number(feeBreakdown.deliveryBoyFee ?? 0) || 0,
            multiRestaurantSurcharge: Number(
                feeBreakdown.isMultiRestaurant ? feeBreakdown.additionalCharge : 0,
            ) || 0,
            speedFeeModifier: Number(feeBreakdown.speedFeeModifier ?? speed.feeModifier ?? 0) || 0,
            speedShareDriver: Number(feeBreakdown.speedShareDriver ?? speed.driver ?? 0) || 0,
        },
    };
}

/**
 * Admin Revenue: per-order platform earning with payment-source breakdown.
 * Salary partners → rider payout ₹0, full delivery charge attributed to admin.
 * Per-order partners → rider gets slab + speed share + multi-resto; admin keeps the rest.
 */
export async function getAdminRevenue(query = {}) {
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const limit = Math.max(1, Math.min(100, parseInt(query.limit, 10) || 25));
    const skip = (page - 1) * limit;

    const filter = {
        orderStatus: 'delivered',
    };

    const createdAtFilter = buildCreatedAtFilterFromQuery(query);
    if (createdAtFilter.$gte || createdAtFilter.$lte) {
        filter.createdAt = createdAtFilter;
    }

    const search = String(query.search || '').trim();
    if (search) {
        const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const [partners, restaurants] = await Promise.all([
            FoodDeliveryPartner.find({
                $or: [{ name: regex }, { phone: regex }, { email: regex }],
            }).select('_id').lean(),
            FoodRestaurant.find({
                $or: [{ restaurantName: regex }, { name: regex }],
            }).select('_id').lean(),
        ]);
        filter.$or = [
            { order_id: regex },
            { orderId: regex },
            { 'dispatch.deliveryPartnerId': { $in: partners.map((p) => p._id) } },
            { restaurantId: { $in: restaurants.map((r) => r._id) } },
        ];
    }

    const employmentTypeFilter = String(query.employmentType || '').trim().toLowerCase();

    const [orders, total, summaryAgg] = await Promise.all([
        FoodOrder.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .select(
                'order_id orderId orderStatus createdAt deliveredAt pricing riderEarning platformProfit platformRevenue settlementBreakdown driverSettlement dispatch.deliveryPartnerId restaurantId customerName',
            )
            .populate({ path: 'dispatch.deliveryPartnerId', select: 'name phone employmentType' })
            .populate({ path: 'restaurantId', select: 'restaurantName name' })
            .lean(),
        FoodOrder.countDocuments(filter),
        FoodOrder.aggregate([
            { $match: filter },
            {
                $group: {
                    _id: null,
                    totalAdminEarning: { $sum: { $ifNull: ['$platformProfit', 0] } },
                    totalOrders: { $sum: 1 },
                    totalDeliveryFee: { $sum: { $ifNull: ['$pricing.deliveryFee', 0] } },
                    totalPlatformFee: { $sum: { $ifNull: ['$pricing.platformFee', 0] } },
                    totalCommission: { $sum: { $ifNull: ['$pricing.restaurantCommission', 0] } },
                    totalRiderPayout: { $sum: { $ifNull: ['$riderEarning', 0] } },
                },
            },
        ]),
    ]);

    let rows = orders.map((order) => {
        const built = buildAdminRevenueSources(order);
        const partner = order.dispatch?.deliveryPartnerId;
        return {
            _id: String(order._id),
            orderId: order.order_id || order.orderId || String(order._id),
            orderStatus: order.orderStatus,
            createdAt: order.createdAt,
            deliveredAt: order.deliveredAt || order.deliveryState?.deliveredAt || null,
            restaurantName: order.restaurantId?.restaurantName || order.restaurantId?.name || 'N/A',
            customerName: order.customerName || 'N/A',
            deliveryPartnerName: partner?.name || 'N/A',
            deliveryPartnerPhone: partner?.phone || '',
            employmentType: built.employmentType,
            isSalary: built.isSalary,
            orderTotal: Number(order.pricing?.total || 0) || 0,
            deliveryFee: built.deliveryFee,
            adminEarning: built.adminEarning,
            riderPayout: built.riderPayout,
            sources: built.sources,
        };
    });

    if (employmentTypeFilter === 'salary' || employmentTypeFilter === 'per_order') {
        rows = rows.filter((r) => r.employmentType === employmentTypeFilter);
    }

    const agg = summaryAgg?.[0] || {};
    return {
        rows,
        summary: {
            totalAdminEarning: Number(agg.totalAdminEarning || 0),
            totalOrders: Number(agg.totalOrders || total || 0),
            totalDeliveryFee: Number(agg.totalDeliveryFee || 0),
            totalPlatformFee: Number(agg.totalPlatformFee || 0),
            totalCommission: Number(agg.totalCommission || 0),
            totalRiderPayout: Number(agg.totalRiderPayout || 0),
            averageAdminEarning:
                Number(agg.totalOrders) > 0
                    ? Number((Number(agg.totalAdminEarning || 0) / Number(agg.totalOrders)).toFixed(2))
                    : 0,
        },
        pagination: {
            page,
            limit,
            total,
            pages: Math.ceil(total / limit) || 1,
        },
    };
}

export async function getAdminRevenueOrder(orderId) {
    const raw = String(orderId || '').trim();
    if (!raw) throw new ValidationError('Order id required');

    const identity = mongoose.Types.ObjectId.isValid(raw)
        ? { _id: new mongoose.Types.ObjectId(raw) }
        : { $or: [{ order_id: raw }, { orderId: raw }] };

    const order = await FoodOrder.findOne(identity)
        .select(
            'order_id orderId orderStatus createdAt deliveredAt pricing riderEarning platformProfit platformRevenue settlementBreakdown driverSettlement dispatch restaurantId customerName customerPhone payment',
        )
        .populate({ path: 'dispatch.deliveryPartnerId', select: 'name phone employmentType salaryAmount salaryDuration' })
        .populate({ path: 'restaurantId', select: 'restaurantName name' })
        .lean();

    if (!order) {
        throw new ValidationError('Order not found');
    }

    const built = buildAdminRevenueSources(order);
    const partner = order.dispatch?.deliveryPartnerId;
    const feeBreakdown = order.pricing?.deliveryFeeBreakdown || {};

    return {
        order: {
            _id: String(order._id),
            orderId: order.order_id || order.orderId || String(order._id),
            orderStatus: order.orderStatus,
            createdAt: order.createdAt,
            deliveredAt: order.deliveredAt || null,
            restaurantName: order.restaurantId?.restaurantName || order.restaurantId?.name || 'N/A',
            customerName: order.customerName || 'N/A',
            customerPhone: order.customerPhone || '',
            paymentMethod: order.payment?.method || '',
            paymentStatus: order.payment?.status || '',
            orderTotal: Number(order.pricing?.total || 0) || 0,
            deliveryPartner: partner
                ? {
                    id: String(partner._id),
                    name: partner.name || 'N/A',
                    phone: partner.phone || '',
                    employmentType: partner.employmentType || built.employmentType,
                    salaryAmount: partner.salaryAmount,
                    salaryDuration: partner.salaryDuration,
                }
                : null,
            adminEarning: built.adminEarning,
            riderPayout: built.riderPayout,
            employmentType: built.employmentType,
            isSalary: built.isSalary,
            sources: built.sources,
            deliveryFeeBreakdown: {
                source: feeBreakdown.source,
                distanceKm: feeBreakdown.distanceKm,
                userCharge: feeBreakdown.userCharge,
                deliveryBoyFee: feeBreakdown.deliveryBoyFee,
                isMultiRestaurant: feeBreakdown.isMultiRestaurant,
                isSplitOrder: feeBreakdown.isSplitOrder,
                additionalCharge: feeBreakdown.additionalCharge,
                speedFeeModifier: feeBreakdown.speedFeeModifier,
                speedShareAdmin: feeBreakdown.speedShareAdmin,
                speedShareDriver: feeBreakdown.speedShareDriver,
                riderFee: feeBreakdown.riderFee,
                fee: feeBreakdown.fee,
            },
            payoutRule: built.isSalary
                ? 'Salary partner — no per-order rider payout; full delivery charge attributed to admin.'
                : 'Per-order partner — rider earns distance slab Delivery Boy Fee + multi-restaurant surcharge + Cart Delivery Speed driver share.',
        },
    };
}

// ----- Earning Addon Offers (admin) -----
export async function getEarningAddons() {
    const list = await FoodEarningAddon.find({})
        .sort({ createdAt: -1 })
        .lean();

    const now = Date.now();
    const earningAddons = list.map((a) => {
        const start = a.startDate ? new Date(a.startDate).getTime() : 0;
        const end = a.endDate ? new Date(a.endDate).getTime() : 0;
        const isValid = Boolean(a.status === 'active' && start && end && now >= start && now <= end);
        const isExpired = Boolean(end && now > end);

        return {
            ...a,
            isValid,
            status: isExpired ? 'expired' : (a.status || 'inactive')
        };
    });

    return { earningAddons };
}

export async function createEarningAddon(body) {
    const created = await FoodEarningAddon.create({
        title: body.title,
        requiredOrders: body.requiredOrders,
        earningAmount: body.earningAmount,
        startDate: body.startDate,
        endDate: body.endDate,
        maxRedemptions: body.maxRedemptions ?? null,
        status: 'active'
    });
    return created.toObject();
}

export async function updateEarningAddon(id, body) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await FoodEarningAddon.findById(id);
    if (!doc) return null;
    doc.title = body.title;
    doc.requiredOrders = body.requiredOrders;
    doc.earningAmount = body.earningAmount;
    doc.startDate = body.startDate;
    doc.endDate = body.endDate;
    doc.maxRedemptions = body.maxRedemptions ?? null;
    await doc.save();
    return doc.toObject();
}

export async function deleteEarningAddon(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const deleted = await FoodEarningAddon.findByIdAndDelete(id).lean();
    return deleted ? { id } : null;
}

export async function toggleEarningAddonStatus(id, status) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    return FoodEarningAddon.findByIdAndUpdate(id, { $set: { status } }, { new: true }).lean();
}

// ----- Earning Addon History (admin) -----
export async function getEarningAddonHistory(query = {}) {
    const { page = 1, limit = 1000, search } = query;
    const filter = {};

    // Optional search by delivery partner name/phone/email or offer title.
    // Keep it simple and fast: only apply when search is provided.
    let partnerIds = null;
    let offerIds = null;
    if (search && typeof search === 'string' && search.trim()) {
        const term = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        partnerIds = await FoodDeliveryPartner.find({
            $or: [
                { name: { $regex: term, $options: 'i' } },
                { phone: { $regex: term, $options: 'i' } },
                { email: { $regex: term, $options: 'i' } }
            ]
        }).select('_id').lean();
        offerIds = await FoodEarningAddon.find({ title: { $regex: term, $options: 'i' } }).select('_id').lean();
        filter.$or = [
            { deliveryPartnerId: { $in: (partnerIds || []).map((p) => p._id) } },
            { offerId: { $in: (offerIds || []).map((o) => o._id) } }
        ];
    }

    const skip = Math.max(0, (Number(page) || 1) - 1) * Math.max(1, Math.min(1000, Number(limit) || 100));
    const limitNum = Math.max(1, Math.min(1000, Number(limit) || 100));

    const [list, total] = await Promise.all([
        FoodEarningAddonHistory.find(filter)
            .sort({ completedAt: -1, createdAt: -1 })
            .skip(skip)
            .limit(limitNum)
            .populate({ path: 'deliveryPartnerId', select: 'name phone email' })
            .populate({ path: 'offerId', select: 'title requiredOrders earningAmount' })
            .lean(),
        FoodEarningAddonHistory.countDocuments(filter)
    ]);

    const history = list.map((h, index) => {
        const partner = h.deliveryPartnerId;
        const offer = h.offerId;
        const partnerId = partner?._id ? String(partner._id) : null;
        return {
            _id: h._id,
            sl: skip + index + 1,
            deliveryPartnerId: partnerId,
            deliveryId: partnerId ? `DP-${partnerId.slice(-8).toUpperCase()}` : null,
            deliveryman: partner?.name || '',
            deliveryPhone: partner?.phone || 'N/A',
            offerTitle: offer?.title || '',
            ordersCompleted: h.ordersCompleted ?? 0,
            ordersRequired: h.ordersRequired ?? offer?.requiredOrders ?? 0,
            earningAmount: h.earningAmount ?? offer?.earningAmount ?? 0,
            totalEarning: h.totalEarning ?? h.earningAmount ?? 0,
            status: h.status || 'pending',
            date: h.completedAt || h.createdAt,
            completedAt: h.completedAt || h.createdAt
        };
    });

    return {
        history,
        pagination: {
            page: Number(page) || 1,
            limit: limitNum,
            total,
            pages: Math.ceil(total / limitNum) || 1
        }
    };
}

export async function creditEarningAddonHistory(historyId, notes) {
    if (!historyId || !mongoose.Types.ObjectId.isValid(historyId)) return null;
    const doc = await FoodEarningAddonHistory.findById(historyId).populate('offerId');
    if (!doc) return null;
    if (doc.status !== 'pending') return doc.toObject();

    const amountToCredit = Number(doc.earningAmount || 0);

    // 1. Update history status
    doc.status = 'credited';
    doc.creditedAt = new Date();
    doc.creditedNotes = typeof notes === 'string' ? notes.trim() : '';
    await doc.save();

    // 2. Credit the wallet
    if (amountToCredit > 0) {
        await FoodDeliveryWallet.findOneAndUpdate(
            { deliveryPartnerId: doc.deliveryPartnerId },
            { $inc: { balance: amountToCredit, totalEarnings: amountToCredit } },
            { upsert: true }
        );

        // 3. Create a transaction for ledger
        try {
            await DeliveryBonusTransaction.create({
                deliveryPartnerId: doc.deliveryPartnerId,
                transactionId: `ADDON-${String(doc._id).slice(-8).toUpperCase()}-${Date.now().toString().slice(-4)}`,
                amount: amountToCredit,
                reference: `Earning Addon: ${doc.offerId?.title || 'Offer Reward'}`
            });
        } catch (txnError) {
            console.error('Failed to create bonus transaction:', txnError);
            // Non-blocking but should be logged.
        }
    }

    try {
        const { notifyOwnerSafely } = await import('../../../../core/notifications/firebase.service.js');
        await notifyOwnerSafely(
            { ownerType: 'DELIVERY_PARTNER', ownerId: doc.deliveryPartnerId },
            {
                title: 'Incentive Credited! Ã°Å¸Å½Â¯',
                body: `Your incentive for "${doc.offerId?.title || 'Earning Addon'}" has been approved and moved to your pocket.`,
                image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                data: {
                    type: 'incentive_credited',
                    historyId: String(doc._id),
                    amount: String(doc.earningAmount || 0)
                }
            }
        );
    } catch (e) {
        console.error('Failed to send incentive credited notification:', e);
    }

    return doc.toObject();
}

export async function cancelEarningAddonHistory(historyId, reason) {
    if (!historyId || !mongoose.Types.ObjectId.isValid(historyId)) return null;
    const doc = await FoodEarningAddonHistory.findById(historyId).populate('offerId');
    if (!doc) return null;
    if (doc.status !== 'pending') return doc.toObject();
    doc.status = 'cancelled';
    doc.cancelledAt = new Date();
    doc.cancelReason = typeof reason === 'string' ? reason.trim() : '';
    await doc.save();

    try {
        const { notifyOwnerSafely } = await import('../../../../core/notifications/firebase.service.js');
        await notifyOwnerSafely(
            { ownerType: 'DELIVERY_PARTNER', ownerId: doc.deliveryPartnerId },
            {
                title: 'Incentive Update Ã°Å¸â€œâ€¹',
                body: `Your incentive request for "${doc.offerId?.title || 'Earning Addon'}" was not approved. Reason: ${doc.cancelReason || 'Ineligible'}`,
                image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                data: {
                    type: 'incentive_rejected',
                    historyId: String(doc._id),
                    reason: doc.cancelReason
                }
            }
        );
    } catch (e) {
        console.error('Failed to send incentive rejection notification:', e);
    }

    return doc.toObject();
}

export async function checkEarningAddonCompletions(deliveryPartnerId, _force = false) {
    const now = new Date();
    
    // Only search for active offers that are currently running.
    const activeOffers = await FoodEarningAddon.find({
        status: 'active',
        startDate: { $lte: now },
        endDate: { $gte: now }
    }).lean();

    if (activeOffers.length === 0) return { completionsFound: 0 };

    let partnerIds = [];
    if (deliveryPartnerId === 'all') {
        const partners = await FoodDeliveryPartner.find({ status: 'approved' }).select('_id').lean();
        partnerIds = partners.map(p => p._id);
    } else if (deliveryPartnerId && mongoose.Types.ObjectId.isValid(deliveryPartnerId)) {
        partnerIds = [deliveryPartnerId];
    }

    if (partnerIds.length === 0) return { completionsFound: 0 };

    let globalCompletions = 0;

    for (const pId of partnerIds) {
        for (const offer of activeOffers) {
            // Find existing history so we don't grant it twice for the same offer.
            const existing = await FoodEarningAddonHistory.findOne({
                deliveryPartnerId: pId,
                offerId: offer._id,
                status: { $in: ['pending', 'credited'] }
            }).lean();

            if (existing) continue;

            // Count orders delivered by this partner during the offer period.
            const orderCount = await FoodOrder.countDocuments({
                'dispatch.deliveryPartnerId': pId,
                orderStatus: 'delivered',
                createdAt: { $gte: offer.startDate, $lte: offer.endDate }
            });

            if (orderCount >= (offer.requiredOrders || 1)) {
                // Requirement met!
                await FoodEarningAddonHistory.create({
                    offerId: offer._id,
                    deliveryPartnerId: pId,
                    ordersCompleted: orderCount,
                    ordersRequired: offer.requiredOrders,
                    earningAmount: offer.earningAmount,
                    totalEarning: offer.earningAmount,
                    status: 'pending',
                    completedAt: now
                });
                
                // Update current redemptions in addon
                await FoodEarningAddon.findByIdAndUpdate(offer._id, { $inc: { currentRedemptions: 1 } });
                
                globalCompletions++;
            }
        }
    }

    return { completionsFound: globalCompletions };
}

const pickText = (value) => {
    if (value == null) return '';
    const text = String(value).trim();
    return text;
};

const buildDeliveryPartnerDetail = (partner, identity = null) => {
    const kyc = identity?.kyc || {};
    const bank = identity?.bank || {};
    const foodVehicle = identity?.foodVehicle || {};

    const aadhaarNumber = pickText(kyc.aadhaar?.number) || pickText(partner.aadharNumber);
    const aadhaarFront = pickText(kyc.aadhaar?.documentUrl) || pickText(partner.aadharPhoto);
    const aadhaarBack = pickText(kyc.aadhaar?.backDocumentUrl);
    const panNumber = pickText(kyc.pan?.number) || pickText(partner.panNumber);
    const panPhoto = pickText(kyc.pan?.documentUrl) || pickText(partner.panPhoto);
    const dlNumber = pickText(kyc.drivingLicense?.number) || pickText(partner.drivingLicenseNumber);
    const dlPhoto = pickText(kyc.drivingLicense?.documentUrl) || pickText(partner.drivingLicensePhoto);
    const selfieUrl = pickText(identity?.onboardingSelfieUrl) || pickText(partner.profilePhoto);

    const vehicleMake = pickText(foodVehicle.make);
    const vehicleModel = pickText(foodVehicle.model);
    const vehicleName =
        [vehicleMake, vehicleModel].filter(Boolean).join(' ').trim() || pickText(partner.vehicleName);

    const accountHolder = pickText(bank.accountHolderName) || pickText(partner.bankAccountHolderName);
    const accountNumber = pickText(bank.accountNumber) || pickText(partner.bankAccountNumber);
    const ifscCode = pickText(bank.ifscCode) || pickText(partner.bankIfscCode);
    const bankName = pickText(bank.bankName) || pickText(partner.bankName);
    const branchName = pickText(bank.branchName);
    const upiId = pickText(bank.upiId) || pickText(partner.upiId);
    const upiQrCode = pickText(bank.upiQrCodeUrl) || pickText(partner.upiQrCode);

    const deliveryId = partner._id
        ? `DP-${partner._id.toString().slice(-8).toUpperCase()}`
        : null;

    return {
        ...partner,
        identityId: partner.identityId || null,
        name: pickText(partner.name) || pickText(identity?.name),
        email: pickText(partner.email) || pickText(identity?.email) || null,
        phone: pickText(partner.phone) || pickText(identity?.phone),
        countryCode: partner.countryCode || identity?.countryCode || '+91',
        city: pickText(partner.city) || pickText(identity?.city),
        state: pickText(partner.state) || pickText(identity?.state) || null,
        gender: pickText(identity?.gender) || null,
        deliveryId,
        status: partner.status === 'rejected' ? 'blocked' : partner.status,
        rejectionReason: partner.rejectionReason || null,
        rejectedAt: partner.rejectedAt || null,
        approvedAt: partner.approvedAt || null,
        submissionHistory: Array.isArray(partner.submissionHistory) ? partner.submissionHistory : [],
        isResubmission: Array.isArray(partner.submissionHistory) && partner.submissionHistory.length > 0,
        onboardingServices: Array.isArray(identity?.onboardingServices)
            ? identity.onboardingServices
            : [],
        serviceStatuses: identity?.serviceStatuses || null,
        onboardingComplete: Boolean(identity?.onboardingComplete),
        profileImage: selfieUrl ? { url: selfieUrl } : partner.profilePhoto ? { url: partner.profilePhoto } : null,
        profilePhoto: selfieUrl || partner.profilePhoto || null,
        documents: {
            aadhar:
                aadhaarNumber || aadhaarFront || aadhaarBack
                    ? {
                          number: aadhaarNumber || null,
                          document: aadhaarFront || null,
                          backDocument: aadhaarBack || null,
                      }
                    : null,
            pan:
                panNumber || panPhoto
                    ? {
                          number: panNumber || null,
                          document: panPhoto || null,
                      }
                    : null,
            drivingLicense:
                dlNumber || dlPhoto
                    ? {
                          number: dlNumber || null,
                          document: dlPhoto || null,
                      }
                    : null,
            selfie: selfieUrl ? { document: selfieUrl } : null,
            bankDetails:
                accountHolder || accountNumber || ifscCode || bankName || branchName || upiId || upiQrCode
                    ? {
                          accountHolderName: accountHolder || null,
                          accountNumber: accountNumber || null,
                          ifscCode: ifscCode || null,
                          bankName: bankName || null,
                          branchName: branchName || null,
                          upiId: upiId || null,
                          upiQrCode: upiQrCode || null,
                      }
                    : null,
        },
        location:
            partner.address || partner.city || partner.state || identity?.city || identity?.state
                ? {
                      addressLine1: pickText(partner.address) || null,
                      city: pickText(partner.city) || pickText(identity?.city) || null,
                      state: pickText(partner.state) || pickText(identity?.state) || null,
                  }
                : null,
        vehicle:
            foodVehicle.type ||
            foodVehicle.number ||
            partner.vehicleType ||
            partner.vehicleNumber ||
            vehicleName
                ? {
                      type: pickText(foodVehicle.type) || pickText(partner.vehicleType) || null,
                      brand: vehicleMake || vehicleName || null,
                      model: vehicleModel || null,
                      name: vehicleName || null,
                      number: pickText(foodVehicle.number) || pickText(partner.vehicleNumber) || null,
                      color: pickText(foodVehicle.color) || null,
                      photoUrl: pickText(foodVehicle.photoUrl) || null,
                      rcUrl: pickText(foodVehicle.rcUrl) || null,
                      insuranceUrl: pickText(foodVehicle.insuranceUrl) || null,
                      commercialPermitUrl: pickText(foodVehicle.commercialPermitUrl) || null,
                      pucUrl: pickText(foodVehicle.pucUrl) || null,
                  }
                : null,
    };
};

export async function getDeliveryPartnerById(id) {
    const partner = await FoodDeliveryPartner.findById(id).lean();
    if (!partner) return null;

    let identity = null;
    if (partner.identityId) {
        identity = await BuddyIdentity.findById(partner.identityId).lean();
    }
    if (!identity && partner.phone) {
        identity = await BuddyIdentity.findOne({ phone: partner.phone }).lean();
    }

    const detail = buildDeliveryPartnerDetail(partner, identity);

    if (identity) {
        const { getEffectiveServiceStatus, ONBOARDING_SERVICES } = await import(
            '../../../../core/identity/driverOnboardingAdmin.service.js'
        );
        detail.serviceStatuses = ONBOARDING_SERVICES.reduce((acc, svc) => {
            acc[svc] = getEffectiveServiceStatus(identity, svc, partner);
            return acc;
        }, {});
    }

    return detail;
}

export async function updateDeliveryPartner(id, payload = {}) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        throw new ValidationError('Invalid delivery partner ID');
    }

    const allowed = {};
    if (payload.employmentType !== undefined) {
        const type = String(payload.employmentType || '').trim();
        if (!['per_order', 'salary', 'seller_base'].includes(type)) {
            throw new ValidationError('Invalid employment type');
        }
        allowed.employmentType = type;
    }
    if (payload.salaryDuration !== undefined) {
        const duration = String(payload.salaryDuration || '').trim();
        if (!['weekly', 'monthly'].includes(duration)) {
            throw new ValidationError('Invalid salary duration');
        }
        allowed.salaryDuration = duration;
    }
    if (payload.salaryAmount !== undefined) {
        const amount = Number(payload.salaryAmount);
        if (!Number.isFinite(amount) || amount < 0) {
            throw new ValidationError('Salary amount must be a non-negative number');
        }
        allowed.salaryAmount = amount;
    }
    if (payload.zone !== undefined) {
        allowed.zone = payload.zone || null;
    }
    if (payload.isActive !== undefined) {
        allowed.isActive = Boolean(payload.isActive);
    }
    if (payload.status !== undefined) {
        allowed.status = payload.status;
    }

    if (allowed.employmentType === 'salary' && payload.salaryAmount !== undefined) {
        const amount = Number(payload.salaryAmount);
        if (!Number.isFinite(amount) || amount <= 0) {
            throw new ValidationError('Please set a salary amount greater than 0 for salary partners');
        }
    }

    if (Object.keys(allowed).length === 0) {
        throw new ValidationError('No valid fields to update');
    }

    const partner = await FoodDeliveryPartner.findByIdAndUpdate(
        id,
        { $set: allowed },
        { new: true, runValidators: true },
    ).lean();
    if (allowed.isActive !== undefined) {
        const { setDriverActiveStatus } = await import('../../../../core/identity/driverStatus.service.js');
        await setDriverActiveStatus(id, allowed.isActive).catch(() => {});
    }
    return partner;
}

function resolveSalaryPeriodBounds(duration, query = {}) {
    const now = new Date();
    if (query.fromDate || query.toDate) {
        const start = query.fromDate ? new Date(query.fromDate) : null;
        const end = query.toDate ? new Date(query.toDate) : null;
        if (start && !Number.isNaN(start.getTime())) start.setHours(0, 0, 0, 0);
        if (end && !Number.isNaN(end.getTime())) end.setHours(23, 59, 59, 999);
        if (start && end) return { periodStart: start, periodEnd: end };
    }

    const period = String(query.period || '').trim().toLowerCase();
    if (period === 'today') {
        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        const end = new Date(now);
        end.setHours(23, 59, 59, 999);
        return { periodStart: start, periodEnd: end };
    }

    const useMonthly = duration === 'monthly' || period === 'month';
    if (useMonthly) {
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        start.setHours(0, 0, 0, 0);
        const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        end.setHours(23, 59, 59, 999);
        return { periodStart: start, periodEnd: end };
    }

    // Default / weekly
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - start.getDay()); // Sunday
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return { periodStart: start, periodEnd: end };
}

/**
 * Salary-mode earnings summary for admin.
 * Shows fixed salary, completed orders in period, order worth, and pay status.
 */
export async function getDeliverySalaryEarnings(query = {}) {
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const limit = Math.max(1, Math.min(200, parseInt(query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const partnerFilter = { employmentType: 'salary' };
    if (query.deliveryPartnerId && mongoose.Types.ObjectId.isValid(query.deliveryPartnerId)) {
        partnerFilter._id = new mongoose.Types.ObjectId(query.deliveryPartnerId);
    }
    const search = String(query.search || '').trim();
    if (search) {
        const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        partnerFilter.$or = [{ name: regex }, { phone: regex }, { email: regex }];
    }

    const [partners, total] = await Promise.all([
        FoodDeliveryPartner.find(partnerFilter)
            .sort({ name: 1 })
            .skip(skip)
            .limit(limit)
            .select('name phone email employmentType salaryDuration salaryAmount status createdAt')
            .lean(),
        FoodDeliveryPartner.countDocuments(partnerFilter),
    ]);

    const rows = [];
    let totalSalaryCommitted = 0;
    let totalOrdersCompleted = 0;
    let totalOrdersWorth = 0;
    let unpaidCount = 0;

    for (const partner of partners) {
        const duration = partner.salaryDuration === 'monthly' ? 'monthly' : 'weekly';
        const { periodStart, periodEnd } = resolveSalaryPeriodBounds(duration, query);
        const partnerId = partner._id;

        const deliveredFilter = {
            orderStatus: 'delivered',
            createdAt: { $gte: periodStart, $lte: periodEnd },
            $or: [
                { 'dispatch.deliveryPartnerId': partnerId },
                { 'dispatch.sharedPartnerId': partnerId },
            ],
        };

        const [orderAgg, payment] = await Promise.all([
            FoodOrder.aggregate([
                { $match: deliveredFilter },
                {
                    $group: {
                        _id: null,
                        completedOrders: { $sum: 1 },
                        ordersWorth: { $sum: { $ifNull: ['$pricing.total', 0] } },
                    },
                },
            ]),
            FoodDeliverySalaryPayment.findOne({
                deliveryPartnerId: partnerId,
                periodStart,
                periodEnd,
                status: 'paid',
            })
                .sort({ paidAt: -1 })
                .lean(),
        ]);

        const completedOrders = Number(orderAgg[0]?.completedOrders || 0);
        const ordersWorth = Number(orderAgg[0]?.ordersWorth || 0);
        const salaryAmount = Number(partner.salaryAmount || 0);
        const isPaid = Boolean(payment);

        totalSalaryCommitted += salaryAmount;
        totalOrdersCompleted += completedOrders;
        totalOrdersWorth += ordersWorth;
        if (!isPaid) unpaidCount += 1;

        rows.push({
            deliveryPartnerId: String(partnerId),
            deliveryPartnerName: partner.name || 'N/A',
            deliveryPartnerPhone: partner.phone || 'N/A',
            employmentType: 'salary',
            salaryDuration: duration,
            salaryAmount,
            completedOrders,
            ordersWorth: Number(ordersWorth.toFixed(2)),
            periodStart,
            periodEnd,
            paymentStatus: isPaid ? 'paid' : 'unpaid',
            paidAt: payment?.paidAt || null,
            paymentId: payment?._id ? String(payment._id) : null,
            paymentAmount: payment ? Number(payment.amount || 0) : null,
            paymentNote: payment?.note || '',
            paymentTransactionId: payment?.transactionId || '',
        });
    }

    return {
        earnings: rows,
        summary: {
            totalSalaryPartners: total,
            totalSalaryCommitted: Number(totalSalaryCommitted.toFixed(2)),
            totalOrdersCompleted,
            totalOrdersWorth: Number(totalOrdersWorth.toFixed(2)),
            unpaidCount,
        },
        pagination: {
            page,
            limit,
            total,
            pages: Math.max(1, Math.ceil(total / limit)),
        },
    };
}

export async function getDeliverySalaryPayments(deliveryPartnerId, query = {}) {
    if (!deliveryPartnerId || !mongoose.Types.ObjectId.isValid(deliveryPartnerId)) {
        throw new ValidationError('Invalid delivery partner ID');
    }
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const limit = Math.max(1, Math.min(100, parseInt(query.limit, 10) || 20));
    const skip = (page - 1) * limit;
    const filter = { deliveryPartnerId: new mongoose.Types.ObjectId(deliveryPartnerId) };

    const [docs, total] = await Promise.all([
        FoodDeliverySalaryPayment.find(filter)
            .sort({ paidAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        FoodDeliverySalaryPayment.countDocuments(filter),
    ]);

    return {
        payments: docs.map((p) => ({
            id: String(p._id),
            amount: Number(p.amount || 0),
            salaryDuration: p.salaryDuration,
            periodStart: p.periodStart,
            periodEnd: p.periodEnd,
            completedOrders: Number(p.completedOrders || 0),
            ordersWorth: Number(p.ordersWorth || 0),
            paidAt: p.paidAt,
            note: p.note || '',
            transactionId: p.transactionId || '',
            status: p.status || 'paid',
        })),
        pagination: {
            page,
            limit,
            total,
            pages: Math.max(1, Math.ceil(total / limit)),
        },
    };
}

export async function markDeliverySalaryPaid(payload = {}, adminUser = null) {
    const partnerId = payload.deliveryPartnerId;
    if (!partnerId || !mongoose.Types.ObjectId.isValid(partnerId)) {
        throw new ValidationError('deliveryPartnerId is required');
    }

    const partner = await FoodDeliveryPartner.findById(partnerId).lean();
    if (!partner) throw new ValidationError('Delivery partner not found');
    if (partner.employmentType !== 'salary') {
        throw new ValidationError('Partner is not on salary employment');
    }

    const salaryAmount = Number(payload.amount ?? partner.salaryAmount ?? 0);
    if (!Number.isFinite(salaryAmount) || salaryAmount <= 0) {
        throw new ValidationError('Salary amount must be greater than 0');
    }

    const duration =
        payload.salaryDuration === 'monthly' || partner.salaryDuration === 'monthly'
            ? 'monthly'
            : 'weekly';

    let periodStart = payload.periodStart ? new Date(payload.periodStart) : null;
    let periodEnd = payload.periodEnd ? new Date(payload.periodEnd) : null;
    if (!periodStart || !periodEnd || Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime())) {
        const bounds = resolveSalaryPeriodBounds(duration, payload);
        periodStart = bounds.periodStart;
        periodEnd = bounds.periodEnd;
    }

    const deliveredFilter = {
        orderStatus: 'delivered',
        createdAt: { $gte: periodStart, $lte: periodEnd },
        $or: [
            { 'dispatch.deliveryPartnerId': partner._id },
            { 'dispatch.sharedPartnerId': partner._id },
        ],
    };
    const orderAgg = await FoodOrder.aggregate([
        { $match: deliveredFilter },
        {
            $group: {
                _id: null,
                completedOrders: { $sum: 1 },
                ordersWorth: { $sum: { $ifNull: ['$pricing.total', 0] } },
            },
        },
    ]);

    const completedOrders = Number(orderAgg[0]?.completedOrders || 0);
    const ordersWorth = Number(orderAgg[0]?.ordersWorth || 0);
    const transactionId =
        String(payload.transactionId || '').trim() ||
        `SAL-${String(partner._id).slice(-6).toUpperCase()}-${Date.now().toString().slice(-6)}`;

    const existing = await FoodDeliverySalaryPayment.findOne({
        deliveryPartnerId: partner._id,
        periodStart,
        periodEnd,
    }).lean();
    if (existing) {
        throw new ValidationError('Salary for this period is already marked as paid');
    }

    const payment = await FoodDeliverySalaryPayment.create({
        deliveryPartnerId: partner._id,
        amount: salaryAmount,
        salaryDuration: duration,
        periodStart,
        periodEnd,
        completedOrders,
        ordersWorth,
        paidAt: new Date(),
        note: String(payload.note || '').trim(),
        transactionId,
        createdByAdminId: adminUser?._id || adminUser?.id || null,
        status: 'paid',
    });

    return {
        payment: {
            id: String(payment._id),
            deliveryPartnerId: String(partner._id),
            amount: payment.amount,
            salaryDuration: payment.salaryDuration,
            periodStart: payment.periodStart,
            periodEnd: payment.periodEnd,
            completedOrders: payment.completedOrders,
            ordersWorth: payment.ordersWorth,
            paidAt: payment.paidAt,
            note: payment.note,
            transactionId: payment.transactionId,
            status: payment.status,
        },
    };
}

export async function getDeliverymanReviews(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 1000);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const filter = {
        'ratings.deliveryPartner.rating': { $exists: true, $ne: null }
    };

    if (query.search && String(query.search).trim()) {
        const term = String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const searchRegex = new RegExp(term, 'i');
        
        // Find delivery partners matching search
        const partners = await FoodDeliveryPartner.find({
            $or: [
                { name: searchRegex },
                { phone: searchRegex }
            ]
        }).select('_id').lean();
        
        // Find customers matching search
        const customers = await FoodUser.find({
            $or: [
                { name: searchRegex },
                { email: searchRegex }
            ]
        }).select('_id').lean();

        filter.$or = [
            { orderId: searchRegex },
            { 'ratings.deliveryPartner.comment': searchRegex },
            { 'dispatch.deliveryPartnerId': { $in: partners.map(p => p._id) } },
            { userId: { $in: customers.map(c => c._id) } }
        ];
    }

    const [docs, total] = await Promise.all([
        FoodOrder.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('userId', 'name email phone')
            .populate('dispatch.deliveryPartnerId', 'name phone')
            .select('orderId userId dispatch.deliveryPartnerId ratings.deliveryPartner createdAt deliveryState.deliveredAt')
            .lean(),
        FoodOrder.countDocuments(filter)
    ]);

    const reviews = docs.map((doc, index) => ({
        sl: skip + index + 1,
        orderId: doc.orderId,
        deliveryman: doc.dispatch?.deliveryPartnerId?.name || 'Unknown',
        deliverymanId: doc.dispatch?.deliveryPartnerId?._id || 'N/A',
        deliverymanPhone: doc.dispatch?.deliveryPartnerId?.phone || 'N/A',
        customer: doc.userId?.name || 'Unknown',
        customerId: doc.userId?._id || 'N/A',
        customerPhone: doc.userId?.phone || 'N/A',
        review: doc.ratings?.deliveryPartner?.comment || '',
        rating: doc.ratings?.deliveryPartner?.rating || 0,
        submittedAt: doc.createdAt,
        deliveredAt: doc.deliveryState?.deliveredAt
    }));

    return { reviews, total, page, limit };
}

export async function approveDeliveryPartner(id, service = 'food') {
    const { approveDriverService } = await import('../../../../core/identity/driverOnboardingAdmin.service.js');
    const row = await approveDriverService(id, service || 'food');
    if (!row) return null;

    const partner = row.partnerId
        ? await FoodDeliveryPartner.findById(row.partnerId)
        : await FoodDeliveryPartner.findOne({ identityId: row.identityId });

    if (!partner) {
        return row;
    }

    // Referral crediting on approval for any service; the log check below pays it once.
    {
        try {
        const referrerId = partner.referredBy ? String(partner.referredBy) : '';
        if (referrerId && mongoose.Types.ObjectId.isValid(referrerId)) {
            const already = await FoodReferralLog.findOne({ refereeId: partner._id, role: 'DELIVERY_PARTNER' }).lean();
            if (!already) {
                const settingsDoc = await FoodReferralSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
                const reward = Math.max(0, Number(settingsDoc?.referralRewardDelivery) || 0);
                const limit = Math.max(0, Number(settingsDoc?.referralLimitDelivery) || 0);
                const referrer = await FoodDeliveryPartner.findById(referrerId).select('_id referralCount status').lean();

                if (referrer && referrer.status === 'approved' && reward > 0 && limit > 0 && Number(referrer.referralCount || 0) < limit) {
                    const log = await FoodReferralLog.create({
                        referrerId: referrer._id,
                        refereeId: partner._id,
                        role: 'DELIVERY_PARTNER',
                        rewardAmount: reward,
                        status: 'credited'
                    });

                    await Promise.all([
                        FoodDeliveryPartner.updateOne({ _id: referrer._id }, { $inc: { referralCount: 1 } }),
                        addDeliveryPartnerBonus(
                            { deliveryPartnerId: String(referrer._id), amount: reward, reference: 'Referral bonus' },
                            null
                        )
                    ]);
                } else {
                    await FoodReferralLog.create({
                        referrerId: new mongoose.Types.ObjectId(referrerId),
                        refereeId: partner._id,
                        role: 'DELIVERY_PARTNER',
                        rewardAmount: reward,
                        status: 'rejected',
                        reason: !referrer ? 'referrer_not_found' : reward <= 0 ? 'reward_disabled' : limit <= 0 ? 'limit_disabled' : 'limit_reached'
                    });
                }
            }
        }
        } catch (e) {
        // Never fail approval due to referral errors.
        // eslint-disable-next-line no-console
        console.warn('Referral crediting failed (delivery approval):', e?.message || e);
        }
    }

    try {
        const { notifyOwnerSafely } = await import('../../../../core/notifications/firebase.service.js');
        await notifyOwnerSafely(
            { ownerType: 'DELIVERY_PARTNER', ownerId: partner._id },
            {
                title: 'Welcome Aboard!',
                body: partner.docsHold
                    ? 'Your driver application is approved. Upload your pending documents to start taking orders.'
                    : 'Your driver application has been approved. You can now go online and start earning!',
                image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                data: {
                    type: 'onboarding_approved',
                    partnerId: String(partner._id),
                    service: service || 'food',
                }
            }
        );
    } catch (e) {
        console.error('Failed to send delivery partner approval notification:', e);
    }

    return partner.toObject();
}

export async function rejectDeliveryPartner(id, reason, service = 'food') {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const normalizedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!normalizedReason) {
        throw new ValidationError('Rejection reason is required');
    }

    const { rejectDriverService } = await import('../../../../core/identity/driverOnboardingAdmin.service.js');
    const row = await rejectDriverService(id, service || 'food', normalizedReason);
    if (!row) return null;

    const updated = row.partnerId
        ? await FoodDeliveryPartner.findById(row.partnerId).lean()
        : await FoodDeliveryPartner.findOne({ identityId: row.identityId }).lean();

    if (updated) {
        try {
            const { notifyOwnerSafely } = await import('../../../../core/notifications/firebase.service.js');
            await notifyOwnerSafely(
                { ownerType: 'DELIVERY_PARTNER', ownerId: updated._id },
                {
                    title: 'Onboarding Update',
                    body: `Your driver application was rejected. Reason: ${normalizedReason}.`,
                    image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                    data: {
                        type: 'onboarding_rejected',
                        partnerId: String(updated._id),
                        service: service || 'food',
                        reason: normalizedReason,
                    }
                }
            );
        } catch (e) {
            console.error('Failed to send delivery partner rejection notification:', e);
        }
    }
    return updated;
}

/**
 * Approve every service the driver applied for in one action — this is what the admin's
 * single "Approve" button on a join request calls. Food, Quick Commerce and Taxi all share
 * one FoodDeliveryPartner profile, so there is exactly one notification regardless of how
 * many services were approved.
 */
export async function approveDeliveryPartnerAllServices(id) {
    const { approveDriverAllServices, ONBOARDING_SERVICES } = await import('../../../../core/identity/driverOnboardingAdmin.service.js');
    const rows = await approveDriverAllServices(id);
    if (!rows?.length) return null;

    const approvedServices = rows.map((row) => row.service);
    const partnerId = rows[0]?.partnerId;
    const identityId = rows[0]?.identityId;
    const partner = partnerId
        ? await FoodDeliveryPartner.findById(partnerId)
        : await FoodDeliveryPartner.findOne({ identityId });

    if (!partner) return { services: approvedServices };

    if (approvedServices.length) {
        try {
            const referrerId = partner.referredBy ? String(partner.referredBy) : '';
            if (referrerId && mongoose.Types.ObjectId.isValid(referrerId)) {
                const already = await FoodReferralLog.findOne({ refereeId: partner._id, role: 'DELIVERY_PARTNER' }).lean();
                if (!already) {
                    const settingsDoc = await FoodReferralSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
                    const reward = Math.max(0, Number(settingsDoc?.referralRewardDelivery) || 0);
                    const limit = Math.max(0, Number(settingsDoc?.referralLimitDelivery) || 0);
                    const referrer = await FoodDeliveryPartner.findById(referrerId).select('_id referralCount status').lean();

                    if (referrer && referrer.status === 'approved' && reward > 0 && limit > 0 && Number(referrer.referralCount || 0) < limit) {
                        await FoodReferralLog.create({
                            referrerId: referrer._id,
                            refereeId: partner._id,
                            role: 'DELIVERY_PARTNER',
                            rewardAmount: reward,
                            status: 'credited'
                        });
                        await Promise.all([
                            FoodDeliveryPartner.updateOne({ _id: referrer._id }, { $inc: { referralCount: 1 } }),
                            addDeliveryPartnerBonus(
                                { deliveryPartnerId: String(referrer._id), amount: reward, reference: 'Referral bonus' },
                                null
                            )
                        ]);
                    } else {
                        await FoodReferralLog.create({
                            referrerId: new mongoose.Types.ObjectId(referrerId),
                            refereeId: partner._id,
                            role: 'DELIVERY_PARTNER',
                            rewardAmount: reward,
                            status: 'rejected',
                            reason: !referrer ? 'referrer_not_found' : reward <= 0 ? 'reward_disabled' : limit <= 0 ? 'limit_disabled' : 'limit_reached'
                        });
                    }
                }
            }
        } catch (e) {
            console.warn('Referral crediting failed (delivery approval):', e?.message || e);
        }
    }

    try {
        const { notifyOwnerSafely } = await import('../../../../core/notifications/firebase.service.js');
        const labelFor = { food: 'Food', quickCommerce: 'Quick Commerce', taxi: 'Taxi' };
        const servicesLabel = approvedServices.map((s) => labelFor[s] || s).join(', ');
        await notifyOwnerSafely(
            { ownerType: 'DELIVERY_PARTNER', ownerId: partner._id },
            {
                title: 'Welcome Aboard!',
                body: `Your driver application (${servicesLabel}) has been approved. You can now go online and start earning!`,
                image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                data: {
                    type: 'onboarding_approved',
                    partnerId: String(partner._id),
                    services: approvedServices.join(','),
                }
            }
        );
    } catch (e) {
        console.error('Failed to send delivery partner approval notification:', e);
    }

    return { ...partner.toObject(), approvedServices };
}

/** Reject every service the driver applied for, with one shared reason. */
export async function rejectDeliveryPartnerAllServices(id, reason) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const normalizedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!normalizedReason) {
        throw new ValidationError('Rejection reason is required');
    }

    const { rejectDriverAllServices } = await import('../../../../core/identity/driverOnboardingAdmin.service.js');
    const rows = await rejectDriverAllServices(id, normalizedReason);
    if (!rows?.length) return null;

    const rejectedServices = rows.map((row) => row.service);
    const partnerId = rows[0]?.partnerId;
    const identityId = rows[0]?.identityId;
    const updated = partnerId
        ? await FoodDeliveryPartner.findById(partnerId).lean()
        : await FoodDeliveryPartner.findOne({ identityId }).lean();

    if (updated) {
        try {
            const { notifyOwnerSafely } = await import('../../../../core/notifications/firebase.service.js');
            const labelFor = { food: 'Food', quickCommerce: 'Quick Commerce', taxi: 'Taxi' };
            const servicesLabel = rejectedServices.map((s) => labelFor[s] || s).join(', ');
            await notifyOwnerSafely(
                { ownerType: 'DELIVERY_PARTNER', ownerId: updated._id },
                {
                    title: 'Onboarding Update',
                    body: `Your driver application (${servicesLabel}) was rejected. Reason: ${normalizedReason}.`,
                    image: 'https://i.ibb.co/3m2Yh7r/Appzeto-Brand-Image.png',
                    data: {
                        type: 'onboarding_rejected',
                        partnerId: String(updated._id),
                        services: rejectedServices.join(','),
                        reason: normalizedReason,
                    }
                }
            );
        } catch (e) {
            console.error('Failed to send delivery partner rejection notification:', e);
        }
    }
    return { ...updated, rejectedServices };
}

export async function deleteDeliveryPartner(id) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;
    const { deleteDeliveryAccount } = await import('../../delivery/services/deleteAccount.service.js');
    return await deleteDeliveryAccount(id, { source: 'admin', reason: 'Deleted by admin' });
}

// ----- Zones CRUD -----
export async function getZones(query) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 100, 1), 1000);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;
    const isActive = query.isActive;
    const search = typeof query.search === 'string' ? query.search.trim() : '';

    const filter = {};
    if (isActive !== undefined && isActive !== '') {
        filter.isActive = isActive === 'true' || isActive === '1';
    }
    if (search) {
        filter.$or = [
            { name: { $regex: search, $options: 'i' } },
            { zoneName: { $regex: search, $options: 'i' } },
            { serviceLocation: { $regex: search, $options: 'i' } },
            { country: { $regex: search, $options: 'i' } }
        ];
    }

    const [zones, total] = await Promise.all([
        FoodZone.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        FoodZone.countDocuments(filter)
    ]);
    return { zones, total, page, limit };
}

export async function getZoneById(id) {
    return FoodZone.findById(id).lean();
}

export async function createZone(body) {
    const name = typeof body.name === 'string' ? body.name.trim() : (body.zoneName && body.zoneName.trim()) || '';
    if (!name) return { error: 'Zone name is required' };
    const coordinates = Array.isArray(body.coordinates) ? body.coordinates : [];
    if (coordinates.length < 3) return { error: 'At least 3 coordinates (polygon points) are required' };

    const normalized = coordinates.map((c) => ({
        latitude: Number(c.latitude) || 0,
        longitude: Number(c.longitude) || 0
    }));

    const zone = new FoodZone({
        name,
        zoneName: body.zoneName && body.zoneName.trim() ? body.zoneName.trim() : name,
        country: (body.country && body.country.trim()) || 'India',
        serviceLocation: (body.serviceLocation && body.serviceLocation.trim()) || name,
        unit: body.unit === 'miles' ? 'miles' : 'kilometer',
        coordinates: normalized,
        isActive: body.isActive !== false
    });
    await zone.save();
    return { zone: zone.toObject() };
}

export async function updateZone(id, body) {
    const zone = await FoodZone.findById(id);
    if (!zone) return null;

    if (body.name !== undefined) zone.name = String(body.name).trim();
    if (body.zoneName !== undefined) zone.zoneName = String(body.zoneName).trim();
    if (body.country !== undefined) zone.country = String(body.country).trim();
    if (body.serviceLocation !== undefined) zone.serviceLocation = String(body.serviceLocation).trim();
    if (body.unit !== undefined) zone.unit = body.unit === 'miles' ? 'miles' : 'kilometer';
    if (body.isActive !== undefined) zone.isActive = body.isActive !== false;
    if (Array.isArray(body.coordinates) && body.coordinates.length >= 3) {
        zone.coordinates = body.coordinates.map((c) => ({
            latitude: Number(c.latitude) || 0,
            longitude: Number(c.longitude) || 0
        }));
    }
    if (zone.name) zone.serviceLocation = zone.serviceLocation || zone.name;

    await zone.save();
    return { zone: zone.toObject() };
}

export async function deleteZone(id) {
    const zone = await FoodZone.findByIdAndDelete(id);
    return zone ? { id } : null;
}

// ----- Offer banners (admin) -----
export async function getOfferBanners() {
    const banners = await FoodOfferBanner.find({}).sort({ sortOrder: 1, createdAt: -1 }).lean();
    return { banners };
}

export async function createOfferBanner(body) {
    const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
    if (!imageUrl) return { error: 'Banner image is required' };

    const banner = await FoodOfferBanner.create({
        imageUrl,
        title: (body.title && String(body.title).trim()) || '',
        ctaLink: (body.ctaLink && String(body.ctaLink).trim()) || '',
        zoneIds: Array.isArray(body.zoneIds) ? body.zoneIds : [],
        isActive: body.isActive !== false,
        sortOrder: Number(body.sortOrder) || 0,
        startAt: body.startAt ? new Date(body.startAt) : null,
        endAt: body.endAt ? new Date(body.endAt) : null,
    });
    return { banner: banner.toObject() };
}

export async function updateOfferBanner(id, body) {
    const banner = await FoodOfferBanner.findById(id);
    if (!banner) return null;

    if (body.imageUrl !== undefined) banner.imageUrl = String(body.imageUrl).trim();
    if (body.title !== undefined) banner.title = String(body.title).trim();
    if (body.ctaLink !== undefined) banner.ctaLink = String(body.ctaLink).trim();
    if (body.zoneIds !== undefined) banner.zoneIds = Array.isArray(body.zoneIds) ? body.zoneIds : [];
    if (body.isActive !== undefined) banner.isActive = body.isActive !== false;
    if (body.sortOrder !== undefined) banner.sortOrder = Number(body.sortOrder) || 0;
    if (body.startAt !== undefined) banner.startAt = body.startAt ? new Date(body.startAt) : null;
    if (body.endAt !== undefined) banner.endAt = body.endAt ? new Date(body.endAt) : null;

    await banner.save();
    return { banner: banner.toObject() };
}

export async function deleteOfferBanner(id) {
    const banner = await FoodOfferBanner.findByIdAndDelete(id);
    return banner ? { id } : null;
}

export async function getOfferBannersPublic(zoneId) {
    const now = new Date();
    const filter = {
        isActive: true,
        $and: [
            { $or: [{ startAt: null }, { startAt: { $lte: now } }] },
            { $or: [{ endAt: null }, { endAt: { $gte: now } }] },
        ],
    };
    if (zoneId && mongoose.Types.ObjectId.isValid(zoneId)) {
        filter.$and.push({ $or: [{ zoneIds: { $size: 0 } }, { zoneIds: new mongoose.Types.ObjectId(zoneId) }] });
    } else {
        filter.$and.push({ zoneIds: { $size: 0 } });
    }

    const banners = await FoodOfferBanner.find(filter)
        .sort({ sortOrder: 1, createdAt: -1 })
        .select('imageUrl title ctaLink')
        .lean();
    return { banners };
}

// ----- Order rejection reasons (admin) -----
export async function getOrderRejectionReasons() {
    const reasons = await FoodOrderRejectionReason.find({}).sort({ order_by: 1, createdAt: 1 }).lean();
    return { reasons };
}

export async function createOrderRejectionReason(body) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) return { error: 'Reason title is required' };
    const reason = await FoodOrderRejectionReason.create({
        title,
        order_by: Number(body.order_by) || 0,
        active: body.active !== false,
    });
    return { reason: reason.toObject() };
}

export async function updateOrderRejectionReason(id, body) {
    const reason = await FoodOrderRejectionReason.findById(id);
    if (!reason) return null;
    if (body.title !== undefined) reason.title = String(body.title).trim();
    if (body.order_by !== undefined) reason.order_by = Number(body.order_by) || 0;
    if (body.active !== undefined) reason.active = body.active !== false;
    await reason.save();
    return { reason: reason.toObject() };
}

export async function deleteOrderRejectionReason(id) {
    const reason = await FoodOrderRejectionReason.findByIdAndDelete(id);
    return reason ? { id } : null;
}

/** Public list of active reasons, shown in the restaurant app's reject-order flow. */
export async function getOrderRejectionReasonsPublic() {
    const reasons = await FoodOrderRejectionReason.find({ active: true })
        .sort({ order_by: 1, createdAt: 1 })
        .select('title')
        .lean();
    return { reasons: reasons.map((r) => r.title) };
}

// ----- Withdrawals (admin) -----
export async function getWithdrawals(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 500);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const filter = {};
    if (query.status && query.status !== 'all') {
        filter.status = query.status.toLowerCase();
    }
    if (query.restaurantId && mongoose.Types.ObjectId.isValid(query.restaurantId)) {
        filter.restaurantId = new mongoose.Types.ObjectId(query.restaurantId);
    }

    const [withdrawals, total, statusCountsAgg] = await Promise.all([
        FoodRestaurantWithdrawal.find(filter)
            .populate('restaurantId', 'restaurantName profileImage ownerName phone ownerPhone accountHolderName accountNumber ifscCode accountType upiId upiQrImage')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        FoodRestaurantWithdrawal.countDocuments(filter),
        FoodRestaurantWithdrawal.aggregate([
            { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
        ]),
    ]);

    const statusCounts = { all: 0, pending: 0, approved: 0, rejected: 0 };
    const amountTotals = { all: 0, pending: 0, approved: 0, rejected: 0 };
    for (const row of statusCountsAgg || []) {
        const key = String(row._id || '').toLowerCase();
        const count = Number(row.count) || 0;
        const amount = Number(row.amount) || 0;
        if (Object.prototype.hasOwnProperty.call(statusCounts, key)) {
            statusCounts[key] = count;
            amountTotals[key] = amount;
        }
        statusCounts.all += count;
        amountTotals.all += amount;
    }

    // UI expects status with first letter capitalized, and data in 'requests' key
    const requests = withdrawals.map((w) => ({
        ...w,
        id: w._id,
        restaurantName: w.restaurantId?.restaurantName || 'N/A',
        restaurantIdString: w.restaurantId ? `REST${w.restaurantId._id.toString().slice(-6).padStart(6, '0')}` : 'N/A',
        restaurantBankDetails: {
            accountHolderName: w.restaurantId?.accountHolderName || '',
            accountNumber: w.restaurantId?.accountNumber || '',
            ifscCode: w.restaurantId?.ifscCode || '',
            accountType: w.restaurantId?.accountType || '',
            upiId: w.restaurantId?.upiId || '',
            upiQrImage: w.restaurantId?.upiQrImage || ''
        },
        status: w.status.charAt(0).toUpperCase() + w.status.slice(1)
    }));

    return { requests, total, page, limit, statusCounts, amountTotals };
}

export async function updateWithdrawalStatus(id, { status, adminNote, rejectionReason, transactionId }) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) throw new ValidationError('Invalid withdrawal ID');
    
    const update = {
        status: String(status).toLowerCase(),
        adminNote,
        rejectionReason,
        transactionId,
        processedAt: new Date()
    };

    const updated = await FoodRestaurantWithdrawal.findByIdAndUpdate(
        id,
        { $set: update },
        { new: true }
    ).populate('restaurantId', 'restaurantName').lean();

    if (!updated) throw new ValidationError('Withdrawal request not found');
    return updated;
}

export async function getDeliveryWithdrawals(query = {}) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 30, 1), 100);
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const skip = (page - 1) * limit;

    const filter = {};
    if (query.status && String(query.status).toLowerCase() !== 'all') {
        filter.status = String(query.status).toLowerCase();
    }

    if (query.from || query.to) {
        filter.createdAt = {};
        if (query.from) {
            const from = new Date(query.from);
            if (!Number.isNaN(from.getTime())) {
                from.setHours(0, 0, 0, 0);
                filter.createdAt.$gte = from;
            }
        }
        if (query.to) {
            const to = new Date(query.to);
            if (!Number.isNaN(to.getTime())) {
                to.setHours(23, 59, 59, 999);
                filter.createdAt.$lte = to;
            }
        }
        if (!Object.keys(filter.createdAt).length) {
            delete filter.createdAt;
        }
    }

    const search = String(query.search || '').trim();
    if (search) {
        const partnerOr = [
            { name: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
            { phone: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
        ];
        if (mongoose.Types.ObjectId.isValid(search)) {
            partnerOr.push({ _id: new mongoose.Types.ObjectId(search) });
        }

        const matchedPartners = await FoodDeliveryPartner.find({ $or: partnerOr })
            .select('_id')
            .limit(200)
            .lean();
        const partnerIds = matchedPartners.map((p) => p._id);

        const searchClauses = [];
        if (partnerIds.length) {
            searchClauses.push({ deliveryPartnerId: { $in: partnerIds } });
        }
        if (!Number.isNaN(Number(search))) {
            searchClauses.push({ amount: Number(search) });
        }
        if (searchClauses.length) {
            filter.$or = searchClauses;
        } else {
            // Force empty result when search has no matches
            filter._id = { $exists: false };
        }
    }

    const [withdrawals, total, statusCountsAgg] = await Promise.all([
        FoodDeliveryWithdrawal.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('deliveryPartnerId', 'name phone upiId upiQrCode bankAccountNumber bankIfscCode bankName bankAccountHolderName')
            .lean(),
        FoodDeliveryWithdrawal.countDocuments(filter),
        FoodDeliveryWithdrawal.aggregate([
            { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
        ]),
    ]);

    const statusCounts = { all: 0, pending: 0, approved: 0, rejected: 0 };
    const amountTotals = { all: 0, pending: 0, approved: 0, rejected: 0 };
    for (const row of statusCountsAgg || []) {
        const key = String(row._id || '').toLowerCase();
        const count = Number(row.count) || 0;
        const amount = Number(row.amount) || 0;
        if (Object.prototype.hasOwnProperty.call(statusCounts, key)) {
            statusCounts[key] = count;
            amountTotals[key] = amount;
        }
        statusCounts.all += count;
        amountTotals.all += amount;
    }

    const requests = withdrawals.map((w) => {
        const partner = w.deliveryPartnerId || {};
        const partnerId = partner?._id || w.deliveryPartnerId;
        return {
            ...w,
            id: w._id,
            deliveryPartnerId: partnerId,
            deliveryName: partner?.name || 'N/A',
            deliveryPhone: partner?.phone || 'N/A',
            deliveryIdString: partnerId
                ? `DP-${String(partnerId).slice(-8).toUpperCase()}`
                : 'N/A',
            upiId: w.upiId || partner?.upiId || '',
            upiQrCode: w.upiQrCode || partner?.upiQrCode || '',
            bankDetails: w.bankDetails || {
                accountNumber: partner?.bankAccountNumber || '',
                ifscCode: partner?.bankIfscCode || '',
                bankName: partner?.bankName || '',
                accountHolderName: partner?.bankAccountHolderName || '',
            },
            status: w.status
                ? w.status.charAt(0).toUpperCase() + w.status.slice(1)
                : 'Pending',
        };
    });

    const pages = Math.max(1, Math.ceil(total / limit));

    return {
        requests,
        total,
        page,
        limit,
        pages,
        pagination: { page, limit, total, pages },
        statusCounts,
        amountTotals,
    };
}

export async function updateDeliveryWithdrawalStatus(id, { status, adminNote, rejectionReason, transactionId }) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) throw new ValidationError('Invalid withdrawal ID');

    const nextStatus = String(status || '').toLowerCase();
    if (!['approved', 'rejected'].includes(nextStatus)) {
        throw new ValidationError('Status must be Approved or Rejected');
    }

    const existing = await FoodDeliveryWithdrawal.findById(id);
    if (!existing) throw new ValidationError('Withdrawal request not found');

    if (existing.status !== 'pending') {
        throw new ValidationError(`Withdrawal is already ${existing.status}`);
    }

    const update = {
        status: nextStatus,
        processedAt: new Date(),
    };
    if (adminNote !== undefined) update.adminNote = adminNote;
    if (rejectionReason !== undefined) update.rejectionReason = rejectionReason;
    if (transactionId !== undefined) update.transactionId = transactionId;

    // Atomic pending → nextStatus to avoid double processing
    const updated = await FoodDeliveryWithdrawal.findOneAndUpdate(
        { _id: id, status: 'pending' },
        { $set: update },
        { new: true }
    )
        .populate('deliveryPartnerId', 'name phone')
        .lean();

    if (!updated) {
        throw new ValidationError('Withdrawal was already processed by another admin');
    }

    // On approve, deduct from driver wallet ledger (idempotent via pending guard above)
    if (nextStatus === 'approved') {
        const amount = Number(updated.amount || 0);
        const partnerId = updated.deliveryPartnerId?._id || updated.deliveryPartnerId;
        if (amount > 0 && partnerId) {
            await FoodDeliveryWallet.findOneAndUpdate(
                { deliveryPartnerId: partnerId },
                {
                    $inc: {
                        balance: -amount,
                        totalSettled: amount,
                    },
                    $setOnInsert: {
                        deliveryPartnerId: partnerId,
                        lockedAmount: 0,
                        cashInHand: 0,
                        totalEarnings: 0,
                        totalBonus: 0,
                        totalDeliveries: 0,
                    },
                },
                { upsert: true, new: true }
            );
        }
    }

    return {
        ...updated,
        id: updated._id,
        status: updated.status.charAt(0).toUpperCase() + updated.status.slice(1),
        deliveryName: updated.deliveryPartnerId?.name || 'N/A',
        deliveryPhone: updated.deliveryPartnerId?.phone || 'N/A',
    };
}

/**
 * Fetch delivery partner wallets with financial summary
 */
export async function getDeliveryWallets(query = {}) {
    const limit = parseInt(query.limit, 10) || 20;
    const page = parseInt(query.page, 10) || 1;
    const skip = (page - 1) * limit;

    const filter = { status: 'approved' };
    if (query.search) {
        filter.$or = [
            { name: new RegExp(String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
            { phone: new RegExp(String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }
        ];
    }

    const [partners, total] = await Promise.all([
        FoodDeliveryPartner.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        FoodDeliveryPartner.countDocuments(filter)
    ]);

    // One cash source of truth (Food + Marketplace + Taxi, COD remainder only) - same as dispatch and the rider app.
    const cashSummaries = await getRiderCashSummaries(partners.map((p) => p._id));
    const globalLimit = (await getCashLimits()).deliveryCashLimit;

    const wallets = await Promise.all(partners.map(async (p) => {
        const wallet = await FoodDeliveryWallet.findOne({ deliveryPartnerId: p._id }).lean();
        const partnerIdstr = p._id ? `DP-${p._id.toString().slice(-8).toUpperCase()}` : '—';
        
        if (!p._id) {
            return {
                walletId: wallet?._id,
                deliveryId: p._id,
                name: p.name,
                phone: p.phone || '',
                deliveryIdString: partnerIdstr,
                pocketBalance: 0,
                remainingCashLimit: globalLimit > 0 ? globalLimit : null,
                cashCollected: 0,
                totalEarning: 0,
                bonus: 0,
                totalWithdrawn: 0,
                cashInHand: 0,
            };
        }

        const partnerId = new mongoose.Types.ObjectId(p._id);

        const [earningsAgg, bonusAgg, withdrawalAgg] = await Promise.all([
            riderOrders.aggregate([
                { $match: { 'dispatch.deliveryPartnerId': partnerId, orderStatus: 'delivered' } },
                { $group: { _id: null, totalEarned: { $sum: { $ifNull: ['$riderEarning', 0] } } } }
            ]),
            DeliveryBonusTransaction.aggregate([
                { $match: { deliveryPartnerId: partnerId } },
                { $group: { _id: null, total: { $sum: '$amount' } } }
            ]),
            FoodDeliveryWithdrawal.aggregate([
                { $match: { deliveryPartnerId: partnerId } },
                {
                    $group: {
                        _id: null,
                        totalWithdrawn: {
                            $sum: {
                                $cond: [{ $eq: ['$status', 'approved'] }, { $ifNull: ['$amount', 0] }, 0]
                            }
                        },
                        pendingWithdrawals: {
                            $sum: {
                                $cond: [{ $eq: ['$status', 'pending'] }, { $ifNull: ['$amount', 0] }, 0]
                            }
                        }
                    }
                }
            ])
        ]);

        const totalEarned = Number(earningsAgg?.[0]?.totalEarned) || 0;
        const cash = cashSummaries.get(String(p._id));
        const grossCashCollected = cash ? Object.values(cash.byService).reduce((a, b) => a + b.collected, 0) : 0;
        const cashInHand = cash?.cashInHand || 0;
        const totalBonus = Number(bonusAgg?.[0]?.total) || 0;
        const totalWithdrawn = Number(withdrawalAgg?.[0]?.totalWithdrawn) || 0;
        const pendingWithdrawals = Number(withdrawalAgg?.[0]?.pendingWithdrawals) || 0;
        const pocketBalance = Math.max(0, (totalEarned + totalBonus) - (totalWithdrawn + pendingWithdrawals));

        return {
            walletId: wallet?._id,
            deliveryId: p._id,
            name: p.name,
            phone: p.phone || '',
            deliveryIdString: partnerIdstr,
            pocketBalance,
            remainingCashLimit: cash?.available ?? null,
            cashCollected: grossCashCollected,
            totalEarning: totalEarned,
            bonus: totalBonus,
            totalWithdrawn,
            cashInHand,
            pendingCash: cash?.pendingCash || 0,
            deposited: cash?.deposited || 0,
            lastDepositAt: cash?.lastDepositAt || null,
            cashLimit: globalLimit,
            availableCashLimit: cash?.available ?? null,
            blocked: Boolean(cash?.blocked),
            byService: cash?.byService || null,
        };
    }));

    return { 
        wallets, 
        pagination: { 
            total, 
            page, 
            limit, 
            pages: Math.ceil(total / limit) || 1 
        } 
    };
}

export async function getSidebarBadges(seen = {}) {
    try {
        const [
            pendingRestaurants,
            pendingDeliveryPartners,
            pendingFoods,
            pendingAddons,
            pendingOrders,
            pendingOfflinePayments,
            pendingRestaurantWithdrawals,
            pendingDeliveryWithdrawals,
            openUserSupportTickets,
            openDeliverySupportTickets,
            pendingEarningAddons,
            pendingSafetyReports,
            pendingEmergencyHelp,
            pendingRestaurantComplaints,
            pendingRestaurantCoupons,
            pendingDiningRequests,
            otherModuleCounts
        ] = await Promise.all([
            FoodRestaurant.countDocuments({
                $or: [{ status: 'pending' }, { profileReviewStatus: 'pending' }],
                status: { $ne: 'banned' },
                bannedAt: { $exists: false }
            }),
            FoodDeliveryPartner.countDocuments({ status: 'pending' }),
            FoodItem.countDocuments({ status: 'pending' }),
            FoodAddon.countDocuments({ status: 'pending' }),
            // Same rows as the Pending orders page: not yet accepted, and not an unpaid online attempt.
            FoodOrder.countDocuments({
                orderStatus: { $in: ['created', 'confirmed'] },
                $or: [
                    { 'payment.method': { $in: ['cash', 'wallet'] } },
                    { 'payment.status': { $in: ['paid', 'authorized', 'captured', 'settled'] } }
                ]
            }),
            FoodOrder.countDocuments({ paymentMethod: 'offline_payment', orderStatus: 'pending' }),
            FoodRestaurantWithdrawal.countDocuments({ status: 'pending' }),
            FoodDeliveryWithdrawal.countDocuments({ status: 'pending' }),
            FoodSupportTicket.countDocuments({ status: 'open', userId: { $exists: true }, restaurantId: { $exists: false } }),
            DeliverySupportTicket.countDocuments({ status: 'open' }),
            FoodEarningAddonHistory.countDocuments({ status: 'pending' }),
            FoodSafetyEmergencyReport.countDocuments({ status: { $in: ['unread', 'urgent'] } }),
            FoodDeliveryEmergencyHelp.countDocuments({ status: 'pending' }),
            FoodSupportTicket.countDocuments({ status: 'open', restaurantId: { $exists: true } }),
            FoodOffer.countDocuments({ approvalStatus: 'pending' }),
            FoodDiningRequest.countDocuments({ status: 'pending' }),
            getMarketplaceAndTaxiCounts(seen)
        ]);

        return {
            restaurants: pendingRestaurants,
            deliveryPartners: pendingDeliveryPartners,
            foods: pendingFoods + pendingAddons,
            foodApprovals: pendingFoods,
            orders: pendingOrders,
            offlinePayments: pendingOfflinePayments,
            restaurantWithdrawals: pendingRestaurantWithdrawals,
            deliveryWithdrawals: pendingDeliveryWithdrawals,
            userSupportTickets: openUserSupportTickets,
            deliverySupportTickets: openDeliverySupportTickets,
            earningAddons: pendingEarningAddons,
            safetyReports: pendingSafetyReports,
            emergencyHelp: pendingEmergencyHelp,
            restaurantComplaints: pendingRestaurantComplaints,
            addons: pendingAddons,
            restaurantCoupons: pendingRestaurantCoupons,
            diningRequests: pendingDiningRequests,
            ...otherModuleCounts
        };
    } catch (error) {
        console.error('Error fetching sidebar badges:', error);
        return {};
    }
}

export const DEFAULT_DELIVERY_SPEED_OPTIONS = [
    {
        id: 'eco',
        name: 'Eco Saver',
        badge: 'Save ₹15',
        badgeColor: 'bg-green-50 text-green-700 dark:bg-green-950/30 dark:text-green-400 border border-green-100 dark:border-green-900/30',
        time: '45–55 mins',
        estimatedTime: 50,
        feeModifier: -15,
        driverShareAmount: 0,
        description: 'Batch delivery. Lower carbon footprint.',
        icon: 'leaf',
        isEnabled: true,
        isDefault: false,
        sortOrder: 0,
    },
    {
        id: 'standard',
        name: 'Standard Delivery',
        badge: 'Popular',
        badgeColor: 'bg-orange-50 text-orange-700 dark:bg-orange-950/30 dark:text-orange-400 border border-orange-100 dark:border-orange-900/30',
        time: '25–35 mins',
        estimatedTime: 30,
        feeModifier: 0,
        driverShareAmount: 0,
        description: 'Direct to door. Reliable & prompt partner.',
        icon: 'bike',
        isEnabled: true,
        isDefault: true,
        sortOrder: 1,
    },
    {
        id: 'express',
        name: 'Express Delivery',
        badge: 'Zap Delivery',
        badgeColor: 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400 border border-amber-100 dark:border-amber-900/30',
        time: '15–20 mins',
        estimatedTime: 18,
        feeModifier: 20,
        driverShareAmount: 10,
        description: 'Direct dispatch. Priority mapping partner.',
        icon: 'zap',
        isEnabled: true,
        isDefault: false,
        sortOrder: 2,
    },
];

const ALLOWED_SPEED_ICONS = new Set(['bike', 'leaf', 'zap', 'truck', 'clock']);

export function sanitizeDeliverySpeedOptions(list) {
    // Empty / missing = not configured (no hardcoded defaults reinjected)
    if (!Array.isArray(list) || list.length === 0) {
        return [];
    }

    const sanitized = list
        .map((o, index) => {
            const id = String(o?.id || `option-${index + 1}`)
                .trim()
                .toLowerCase()
                .replace(/\s+/g, '-');
            const name = String(o?.name || '').trim();
            if (!id || !name) return null;
            return {
                id,
                name,
                badge: String(o?.badge || '').trim(),
                badgeColor: String(o?.badgeColor || 'bg-slate-100 text-slate-700 border border-slate-200'),
                time: String(o?.time || '').trim(),
                estimatedTime: Math.max(1, Number(o?.estimatedTime) || 30),
                maxDistanceKm: Math.max(0, Number(o?.maxDistanceKm) || 0),
                feeModifier: Number(o?.feeModifier) || 0,
                driverShareAmount: (() => {
                    const fee = Number(o?.feeModifier) || 0;
                    if (fee <= 0) return 0;
                    const raw = Number(o?.driverShareAmount);
                    if (!Number.isFinite(raw) || raw < 0) return 0;
                    return Math.min(fee, raw);
                })(),
                description: String(o?.description || '').trim(),
                detailTitle: String(o?.detailTitle || '').trim(),
                image: String(o?.image || '').trim(),
                icon: ALLOWED_SPEED_ICONS.has(o?.icon) ? o.icon : 'bike',
                speedMode: SPEED_MODES.includes(o?.speedMode) ? o.speedMode : '',
                isEnabled: o?.isEnabled !== false,
                isDefault: Boolean(o?.isDefault),
                sortOrder: Number.isFinite(Number(o?.sortOrder)) ? Number(o.sortOrder) : index,
            };
        })
        .filter(Boolean);

    if (sanitized.length === 0) {
        return [];
    }

    let defaultSet = false;
    return sanitized
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((o, index) => {
            const isDefault = !defaultSet && o.isDefault;
            if (isDefault) defaultSet = true;
            return { ...o, sortOrder: index, isDefault };
        })
        .map((o, index, arr) => {
            if (!arr.some((item) => item.isDefault) && index === 0) {
                return { ...o, isDefault: true };
            }
            return o;
        });
}

export function getEnabledDeliverySpeedOptions(list) {
    return sanitizeDeliverySpeedOptions(list).filter((o) => o.isEnabled !== false);
}

export async function getDeliveryBoySettings() {
    let settings = await FoodDeliveryBoySettings.findOne({ isActive: true })
        .sort({ createdAt: -1 })
        .lean();
    if (!settings) {
        settings = await FoodDeliveryBoySettings.findOne()
            .sort({ createdAt: -1 })
            .lean();
    }
    if (!settings) {
        return {
            weeklySalarySlabs: [],
            monthlySalarySlabs: [],
            multiOrderEnabled: true,
            multiOrderMaxDistance: 5,
            multiOrderAdditionalCharge: 0,
            maxConcurrentOrders: DEFAULT_MAX_CONCURRENT_ORDERS,
            deliverySpeedOptions: [],
            autoSpeedByDistance: false,
            deliveryPricing: normalizeDeliveryPricing(null),
        };
    }
    return {
        ...settings,
        deliveryPricing: normalizeDeliveryPricing(settings.deliveryPricing),
        // Legacy docs predate order stacking and have no value stored.
        maxConcurrentOrders: clampMaxConcurrentOrders(settings.maxConcurrentOrders),
        deliverySpeedOptions: sanitizeDeliverySpeedOptions(settings.deliverySpeedOptions),
    };
}

export async function upsertDeliveryBoySettings(data) {
    const updatePayload = {};
    // adminCommissionPercentage intentionally ignored — removed from food pay model
    if (data.weeklySalarySlabs !== undefined) updatePayload.weeklySalarySlabs = data.weeklySalarySlabs;
    if (data.monthlySalarySlabs !== undefined) updatePayload.monthlySalarySlabs = data.monthlySalarySlabs;
    if (data.multiOrderEnabled !== undefined) updatePayload.multiOrderEnabled = Boolean(data.multiOrderEnabled);
    if (data.multiOrderMaxDistance !== undefined) {
      const raw = Number(data.multiOrderMaxDistance);
      const clamped = Number.isFinite(raw) ? Math.min(5, Math.max(2, raw)) : 5;
      updatePayload.multiOrderMaxDistance = clamped;
    }
    if (data.multiOrderAdditionalCharge !== undefined) updatePayload.multiOrderAdditionalCharge = Number(data.multiOrderAdditionalCharge) || 0;
    if (data.maxConcurrentOrders !== undefined) {
      updatePayload.maxConcurrentOrders = clampMaxConcurrentOrders(data.maxConcurrentOrders);
    }
    if (data.splitOrderEnabled !== undefined) updatePayload.splitOrderEnabled = Boolean(data.splitOrderEnabled);
    if (data.splitOrderThreshold !== undefined) updatePayload.splitOrderThreshold = Number(data.splitOrderThreshold) || 20;
    if (data.deliverySpeedOptions !== undefined) {
        updatePayload.deliverySpeedOptions = sanitizeDeliverySpeedOptions(data.deliverySpeedOptions);
    }
    if (data.autoSpeedByDistance !== undefined) updatePayload.autoSpeedByDistance = Boolean(data.autoSpeedByDistance);
    if (data.deliveryPricing !== undefined) updatePayload.deliveryPricing = normalizeDeliveryPricing(data.deliveryPricing);
    if (data.isActive !== undefined) updatePayload.isActive = Boolean(data.isActive);
    if (updatePayload.isActive === undefined) updatePayload.isActive = true;

    // Update the same document getDeliveryBoySettings() reads (active first),
    // so partial toggles cannot land on a stale secondary doc.
    let existing = await FoodDeliveryBoySettings.findOne({ isActive: true })
        .sort({ createdAt: -1 });
    if (!existing) {
        existing = await FoodDeliveryBoySettings.findOne().sort({ createdAt: -1 });
    }

    let settings;
    if (existing) {
        settings = await FoodDeliveryBoySettings.findByIdAndUpdate(
            existing._id,
            { $set: updatePayload },
            { new: true },
        ).lean();
    } else {
        settings = await FoodDeliveryBoySettings.create(updatePayload);
        settings = settings.toObject ? settings.toObject() : settings;
    }

    return settings;
}

export async function getPublicDeliverySpeedOptions() {
    const settings = await getDeliveryBoySettings();
    const options = getEnabledDeliverySpeedOptions(settings.deliverySpeedOptions);
    const defaultOption = options.find((o) => o.isDefault) || options[0] || null;
    return { options, defaultOptionId: defaultOption?.id || null, autoByDistance: Boolean(settings.autoSpeedByDistance) && options.some((o) => o.maxDistanceKm > 0) };
}
export async function bulkToggleCod(userIds, status) {
    if (!Array.isArray(userIds) || userIds.length === 0) {
        throw new ValidationError('No users selected');
    }
    const validIds = userIds.filter(id => mongoose.Types.ObjectId.isValid(id));
    if (validIds.length === 0) {
        throw new ValidationError('No valid user IDs provided');
    }
    const result = await FoodUser.updateMany(
        { _id: { $in: validIds } },
        { $set: { isCodEnabled: Boolean(status) } }
    );
    return result;
}
