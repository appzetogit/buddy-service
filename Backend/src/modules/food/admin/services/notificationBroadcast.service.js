import mongoose from 'mongoose';
import { ValidationError, NotFoundError } from '../../../../core/auth/errors.js';
import { FoodUser } from '../../../../core/users/user.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner } from '../../delivery/models/deliveryPartner.model.js';
import { Seller } from '../../../quick-commerce/seller/models/seller.model.js';
import { SellerNotification } from '../../../quick-commerce/seller/models/sellerNotification.model.js';
import { INBOX_TTL_SECONDS } from '../../../../core/notifications/utils/notificationTtl.js';
import { BroadcastNotification } from '../../../../core/notifications/models/notificationBroadcast.model.js';
import { FoodNotification } from '../../../../core/notifications/models/notification.model.js';
import { createInboxNotifications } from '../../../../core/notifications/notification.service.js';
import { notifyOwnersSafely } from '../../../../core/notifications/firebase.service.js';
import { getIO, rooms } from '../../../../config/socket.js';

/** Who each target type reaches. ALL_QC is "All" on the Marketplace page. */
const OWNER_TYPES_OF = {
    ALL: ['USER', 'RESTAURANT', 'DELIVERY_PARTNER', 'SELLER'],
    ALL_QC: ['USER', 'DELIVERY_PARTNER', 'SELLER'],
    USER: ['USER'],
    RESTAURANT: ['RESTAURANT'],
    DELIVERY: ['DELIVERY_PARTNER'],
    SELLER: ['SELLER']
};

const TARGET_LABEL_MAP = {
    ALL: 'All',
    ALL_QC: 'All (Marketplace)',
    USER: 'Users',
    RESTAURANT: 'Restaurants',
    DELIVERY: 'Delivery Partners',
    SELLER: 'Sellers'
};

const toObjectId = (value, fieldName) => {
    if (!value || !mongoose.Types.ObjectId.isValid(String(value))) {
        throw new ValidationError(`${fieldName} is invalid`);
    }
    return new mongoose.Types.ObjectId(String(value));
};

const normalizeText = (value, fieldName, required = true) => {
    const text = String(value || '').trim();
    if (required && !text) {
        throw new ValidationError(`${fieldName} is required`);
    }
    return text;
};

const normalizeTargetType = (value) => {
    const nextValue = String(value || '').trim().toUpperCase();
    if (nextValue !== 'CUSTOM' && !Object.hasOwn(OWNER_TYPES_OF, nextValue)) {
        throw new ValidationError('targetType is invalid');
    }
    return nextValue;
};

const buildUserLabel = (doc) => ({
    label: String(doc?.name || doc?.phone || 'User').trim(),
    subLabel: [doc?.phone, doc?.email].filter(Boolean).join(' • ')
});

const buildRestaurantLabel = (doc) => ({
    label: String(doc?.restaurantName || doc?.ownerName || 'Restaurant').trim(),
    subLabel: [doc?.ownerPhone, doc?.ownerEmail].filter(Boolean).join(' • ')
});

const buildDeliveryLabel = (doc) => ({
    label: String(doc?.name || doc?.phone || 'Delivery Partner').trim(),
    subLabel: [doc?.phone, doc?.email].filter(Boolean).join(' • ')
});

const buildSellerLabel = (doc) => ({
    label: String(doc?.shopName || doc?.name || 'Seller').trim(),
    subLabel: [doc?.phone, doc?.email].filter(Boolean).join(' • ')
});

const modelConfigMap = {
    USER: {
        model: FoodUser,
        query: { isActive: true },
        select: '_id name phone email',
        searchIn: ['name', 'phone', 'email'],
        buildLabel: buildUserLabel
    },
    RESTAURANT: {
        model: FoodRestaurant,
        query: { status: 'approved' },
        select: '_id restaurantName ownerName ownerPhone ownerEmail',
        searchIn: ['restaurantName', 'ownerName', 'ownerPhone', 'ownerEmail'],
        buildLabel: buildRestaurantLabel
    },
    DELIVERY_PARTNER: {
        model: FoodDeliveryPartner,
        query: { status: 'approved' },
        select: '_id name phone email',
        searchIn: ['name', 'phone', 'email'],
        buildLabel: buildDeliveryLabel
    },
    SELLER: {
        model: Seller,
        query: { approvalStatus: 'approved', accountStatus: { $ne: 'deleted' } },
        select: '_id shopName name phone email',
        searchIn: ['shopName', 'name', 'phone', 'email'],
        buildLabel: buildSellerLabel
    }
};

const loadTargetsByOwnerType = async (ownerType, { ids, search } = {}) => {
    const config = modelConfigMap[ownerType];
    const filter = { ...config.query };
    if (ids) filter._id = { $in: ids };
    if (search) {
        const term = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
        filter.$or = config.searchIn.map((field) => ({ [field]: term }));
    }

    const rows = await config.model.find(filter).select(config.select).sort({ createdAt: -1 }).lean();
    return rows.map((row) => ({
        ownerType,
        ownerId: String(row._id),
        ...config.buildLabel(row)
    }));
};

/**
 * The picker for "Particular Persons": everyone of one kind, searched by name / phone / email.
 * shortcut: sends the whole list (a few hundred people today), add paging when one kind passes ~5,000.
 */
export const searchBroadcastRecipients = async ({ ownerType, search } = {}) => {
    const type = String(ownerType || '').trim().toUpperCase();
    if (!Object.hasOwn(modelConfigMap, type)) throw new ValidationError('ownerType is invalid');
    return { items: await loadTargetsByOwnerType(type, { search: String(search || '').trim() }) };
};

/** Picked people are read again from the database, so only active ones the admin may see are reached. */
const resolveCustomTargets = async ({ targets = [], targetIds = [] } = {}) => {
    const picked = Array.isArray(targets) && targets.length
        ? targets
        : (Array.isArray(targetIds) ? targetIds : []).map((ownerId) => ({ ownerType: 'USER', ownerId }));
    const idsByType = new Map();
    for (const target of picked) {
        const ownerType = String(target?.ownerType || '').trim().toUpperCase();
        const ownerId = String(target?.ownerId || '').trim();
        if (!Object.hasOwn(modelConfigMap, ownerType) || !mongoose.Types.ObjectId.isValid(ownerId)) continue;
        idsByType.set(ownerType, [...(idsByType.get(ownerType) || []), ownerId]);
    }
    if (!idsByType.size) {
        throw new ValidationError('Please select at least one recipient for custom broadcast');
    }
    return (await Promise.all([...idsByType].map(([type, ids]) => loadTargetsByOwnerType(type, { ids })))).flat();
};

const resolveTargets = async ({ targetType, targetIds = [], targets = [] } = {}) => {
    if (targetType === 'CUSTOM') return resolveCustomTargets({ targets, targetIds });
    return (await Promise.all(OWNER_TYPES_OF[targetType].map((type) => loadTargetsByOwnerType(type)))).flat();
};

const sellerKey = (broadcastId) => `broadcast:${broadcastId}`;

/** Sellers have their own notification list (the one the seller panel and app read). */
const saveForSellers = async (sellers, { title, message, link, broadcast }) => {
    if (!sellers.length) return;
    const expiresAt = new Date(broadcast.createdAt.getTime() + INBOX_TTL_SECONDS * 1000);
    await SellerNotification.insertMany(sellers.map((seller) => ({
        sellerId: seller.ownerId,
        key: sellerKey(broadcast._id),
        type: 'system',
        title,
        message,
        metadata: { broadcastId: String(broadcast._id), ...(link ? { link } : {}) },
        expiresAt
    })), { ordered: false });
};

const buildNotificationPayload = ({ title, message, link, broadcastId, target }) => ({
    ownerType: target.ownerType,
    ownerId: target.ownerId,
    title,
    message,
    link,
    category: 'broadcast',
    broadcastId,
    metadata: {
        broadcastId: String(broadcastId),
        ownerLabel: target.label || '',
        ownerSubLabel: target.subLabel || ''
    }
});

const emitRealtimeNotifications = (targets = [], broadcast) => {
    const io = getIO();
    if (!io) return;

    for (const target of targets) {
        const ownerId = String(target.ownerId || '');
        if (!ownerId) continue;

        const payload = {
            id: String(broadcast._id),
            title: broadcast.title,
            message: broadcast.message,
            link: broadcast.link || '',
            targetType: broadcast.targetType,
            createdAt: broadcast.createdAt
        };

        if (target.ownerType === 'USER') {
            io.to(rooms.user(ownerId)).emit('admin_notification', payload);
        }
        if (target.ownerType === 'RESTAURANT') {
            io.to(rooms.restaurant(ownerId)).emit('admin_notification', payload);
        }
        if (target.ownerType === 'SELLER') {
            io.to(rooms.seller(ownerId)).emit('seller_notification', { ...payload, type: 'system', key: sellerKey(broadcast._id) });
        }
        if (target.ownerType === 'DELIVERY_PARTNER') {
            io.to(rooms.delivery(ownerId)).emit('admin_notification', payload);
        }
    }
};

const paginationMeta = ({ page = 1, limit = 10 } = {}) => {
    const nextPage = Math.max(1, Number(page) || 1);
    const nextLimit = Math.max(1, Math.min(100, Number(limit) || 10));
    return {
        page: nextPage,
        limit: nextLimit,
        skip: (nextPage - 1) * nextLimit
    };
};

export const createBroadcastNotification = async ({ body = {}, adminId } = {}) => {
    const title = normalizeText(body?.title, 'title');
    const message = normalizeText(body?.message, 'message');
    const link = normalizeText(body?.link, 'link', false);
    const targetType = normalizeTargetType(body?.targetType);
    const resolvedTargets = await resolveTargets({
        targetType,
        targetIds: body?.targetIds,
        targets: body?.targets
    });

    if (!resolvedTargets.length) {
        throw new ValidationError(`No active recipients found for this broadcast`);
    }

    const targetIds = resolvedTargets.map((target) => toObjectId(target.ownerId, 'targetId'));

    const broadcast = await BroadcastNotification.create({
        title,
        message,
        targetType,
        targetIds: targetType === 'CUSTOM' ? targetIds : [],
        // Names are kept only for picked people; "All" would store every customer inside one document.
        targets: (targetType === 'CUSTOM' ? resolvedTargets : []).map((target) => ({
            ownerType: target.ownerType,
            ownerId: toObjectId(target.ownerId, 'ownerId'),
            label: target.label || '',
            subLabel: target.subLabel || ''
        })),
        link,
        createdBy: toObjectId(adminId, 'createdBy'),
        targetCount: resolvedTargets.length
    });

    await createInboxNotifications({
        notifications: resolvedTargets.filter((target) => target.ownerType !== 'SELLER').map((target) =>
            buildNotificationPayload({
                title,
                message,
                link,
                broadcastId: broadcast._id,
                target
            })
        )
    });

    await saveForSellers(resolvedTargets.filter((target) => target.ownerType === 'SELLER'), { title, message, link, broadcast });

    await notifyOwnersSafely(
        resolvedTargets.map((target) => ({
            ownerType: target.ownerType,
            ownerId: target.ownerId
        })),
        {
            title,
            body: message,
            data: {
                type: 'admin_broadcast',
                broadcastId: String(broadcast._id),
                link
            }
        }
    );

    emitRealtimeNotifications(resolvedTargets, broadcast);

    return {
        broadcast,
        targetPreview: resolvedTargets.slice(0, 10)
    };
};

export const getBroadcastNotifications = async ({ page = 1, limit = 10 } = {}) => {
    const { skip, ...meta } = paginationMeta({ page, limit });

    const [items, total] = await Promise.all([
        BroadcastNotification.find({})
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(meta.limit)
            .populate('createdBy', 'name email')
            .lean(),
        BroadcastNotification.countDocuments({})
    ]);

    return {
        items: items.map((item) => ({
            ...item,
            targetLabel:
                item.targetType === 'CUSTOM'
                    ? `${Number(item.targetCount || item.targets?.length || 0)} selected recipients`
                    : TARGET_LABEL_MAP[item.targetType] || item.targetType
        })),
        pagination: {
            page: meta.page,
            limit: meta.limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / meta.limit))
        }
    };
};

export const deleteBroadcastNotification = async (broadcastId) => {
    const normalizedId = toObjectId(broadcastId, 'broadcastId');
    const broadcast = await BroadcastNotification.findByIdAndDelete(normalizedId).lean();

    if (!broadcast) {
        throw new NotFoundError('Broadcast notification not found');
    }

    const [result, sellerResult] = await Promise.all([
        FoodNotification.deleteMany({ broadcastId: normalizedId }),
        SellerNotification.deleteMany({ key: sellerKey(normalizedId) })
    ]);

    return {
        broadcast,
        deletedInboxCount: Number(result?.deletedCount || 0) + Number(sellerResult?.deletedCount || 0)
    };
};
