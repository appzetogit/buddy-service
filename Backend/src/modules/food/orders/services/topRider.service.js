import mongoose from 'mongoose';
import { TopRiderSettings } from '../../delivery/models/topRiderSettings.model.js';
import { FoodDeliveryPartner } from '../../delivery/models/deliveryPartner.model.js';
import { logger } from '../../../../utils/logger.js';

const LIMITS = { radiusKm: [1, 60], waitSeconds: [15, 60], autoMinRating: [0, 5], autoMinRatings: [1, 10000] };
const DEFAULTS = { enabled: false, radiusKm: 5, waitSeconds: 30, autoMinRating: 4.5, autoMinRatings: 10 };

export async function getTopRiderSettings() {
    const doc = await TopRiderSettings.findOne({ key: 'default' }).lean();
    return Object.fromEntries(Object.entries(DEFAULTS).map(([key, value]) => [key, doc?.[key] ?? value]));
}

export async function saveTopRiderSettings(body = {}) {
    const update = {};
    if (body.enabled !== undefined) update.enabled = body.enabled === true;
    for (const [key, [min, max]] of Object.entries(LIMITS)) {
        if (body[key] === undefined) continue;
        const value = Number(body[key]);
        if (body[key] === '' || !Number.isFinite(value) || value < min || value > max) {
            throw Object.assign(new Error(`${key} must be between ${min} and ${max}`), { statusCode: 400 });
        }
        update[key] = value;
    }
    await TopRiderSettings.updateOne({ key: 'default' }, { $set: update }, { upsert: true });
    return getTopRiderSettings();
}

export const isAutoTop = (rider, s) => s.autoMinRating > 0
    && Number(rider?.rating) >= s.autoMinRating && Number(rider?.totalRatings) >= s.autoMinRatings;

const topFilter = (s) => ({
    $or: [
        { topRated: true },
        ...(s.autoMinRating > 0 ? [{ rating: { $gte: s.autoMinRating }, totalRatings: { $gte: s.autoMinRatings } }] : []),
    ],
});

/**
 * The top rated riders who should get this job first: online, live, within the radius and passing the
 * same cash / capacity / gig rules as everyone else. Empty = dispatch normally. Never blocks dispatch.
 */
export async function findTopRiders(findNearby, pickup, searchOptions) {
    try {
        const settings = await getTopRiderSettings();
        if (!settings.enabled || !pickup?.location) return { riders: [], settings };
        const ids = (await FoodDeliveryPartner.find({ availabilityStatus: 'online', ...topFilter(settings) }).select('_id').lean())
            .map((r) => r._id);
        if (!ids.length) return { riders: [], settings };
        const { partners } = await findNearby(pickup, {
            ...searchOptions, maxKm: settings.radiusKm, limit: 50, onlyIds: ids,
        });
        const riders = partners.filter((p) => !p.stalePresence && p.distanceKm != null && p.distanceKm <= settings.radiusKm);
        return { riders, settings };
    } catch (err) {
        logger.warn(`[TopRider] lookup failed, dispatching normally: ${err.message}`);
        return { riders: [], settings: DEFAULTS };
    }
}

/**
 * Opens the order to everyone once the top riders' window ends. In-process because BullMQ is off here;
 * after a restart the stuck-order watchdog picks the order up instead.
 */
export function endTopRoundAfter(seconds, Model, orderId, redispatch) {
    setTimeout(async () => {
        try {
            const res = await Model.collection.updateOne(
                { _id: orderId, 'dispatch.status': 'offered', 'dispatch.acceptedAt': { $exists: false } },
                { $set: { 'dispatch.status': 'unassigned' } },
            );
            if (res.modifiedCount) await redispatch();
        } catch (err) {
            logger.warn(`[TopRider] could not open order ${orderId} to all riders: ${err.message}`);
        }
    }, seconds * 1000 + 250).unref?.();
}

export async function listRidersForTopRating(query = {}) {
    const settings = await getTopRiderSettings();
    const filter = { $and: [{ $or: [{ status: 'approved' }, { isVerified: true }] }] };
    const term = String(query.search || '').trim().slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (term) filter.$and.push({ $or: [{ name: { $regex: term, $options: 'i' } }, { phone: { $regex: term } }] });
    if (query.only === 'top') filter.$and.push(topFilter(settings));
    const [riders, total] = await Promise.all([
        FoodDeliveryPartner.find(filter)
            .select('name phone rating totalRatings topRated availabilityStatus')
            .sort({ topRated: -1, rating: -1, totalRatings: -1, _id: 1 })
            .limit(200)
            .lean(),
        FoodDeliveryPartner.countDocuments(filter),
    ]);
    return {
        total,
        riders: riders.map((r) => ({
            id: String(r._id),
            name: r.name || '',
            phone: r.phone || '',
            rating: r.rating || 0,
            totalRatings: r.totalRatings || 0,
            online: r.availabilityStatus === 'online',
            topRated: r.topRated === true,
            autoTop: isAutoTop(r, settings),
        })),
    };
}

export async function setRiderTopRated(id, topRated) {
    if (!mongoose.isValidObjectId(id)) throw Object.assign(new Error('Invalid delivery partner id'), { statusCode: 400 });
    const res = await FoodDeliveryPartner.updateOne({ _id: id }, { $set: { topRated: topRated === true } });
    if (!res.matchedCount) throw Object.assign(new Error('Delivery partner not found'), { statusCode: 404 });
}
