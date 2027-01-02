import { FoodRestaurant } from '../models/restaurant.model.js';
import { FoodRestaurantOutletTimings } from '../models/outletTimings.model.js';
import { getRestaurantAvailabilityStatus } from '../../shared/utils/restaurantAvailability.js';
import { logger } from '../../../../utils/logger.js';

/** The same instant as a Date whose local fields read India time, whatever the server's time zone. */
export const istWallClock = (now = new Date()) =>
    new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);

/** 'open' / 'closed' by the outlet's own hours at `now` (the toggle ignored); null = no hours set. */
export const hoursState = (timings, now = new Date()) => {
    if (!Array.isArray(timings) || !timings.length) return null;
    const s = getRestaurantAvailabilityStatus(
        { status: 'approved', isAcceptingOrders: true, outletTimings: { timings } },
        istWallClock(now),
    );
    return s.isOpen ? 'open' : 'closed';
};

/**
 * Online at opening time, offline at closing time. Only the crossing of a boundary flips the toggle, so a
 * restaurant that goes offline by hand at 11 stays offline until its next opening. The first sweep after
 * deploy only records where each restaurant is, it changes nothing.
 */
export async function sweepAutoOnline(now = new Date()) {
    const rows = await FoodRestaurantOutletTimings.find({ 'timings.0': { $exists: true } })
        .select('restaurantId timings')
        .lean();
    let flipped = 0;
    for (const { restaurantId, timings } of rows) {
        const state = hoursState(timings, now);
        if (!state) continue;
        await FoodRestaurant.updateOne(
            { _id: restaurantId, autoHoursState: { $exists: false } },
            { $set: { autoHoursState: state } },
        );
        // Going online needs the same checks as the restaurant's own switch.
        const online = state === 'open';
        const res = await FoodRestaurant.updateOne(
            {
                _id: restaurantId,
                autoHoursState: { $exists: true, $ne: state },
                ...(online ? { status: 'approved', profileReviewStatus: { $ne: 'pending' } } : {}),
            },
            { $set: { autoHoursState: state, isAcceptingOrders: online } },
        );
        if (!res.modifiedCount) continue;
        flipped += 1;
        if (online) {
            // Orders customers placed while it was off go to the kitchen now (as the manual switch does).
            try {
                const svc = await import('../../orders/services/order.service.js');
                if (await svc.activateFoodOrdersWaitingForRestaurant({ restaurantId })) {
                    await svc.processScheduledOrderAlerts();
                }
            } catch (err) {
                logger.warn(`[AutoOnline] waiting orders for ${restaurantId}: ${err.message}`);
            }
        }
        try {
            const { notifyOwnerSafely } = await import('../../orders/services/order.helpers.js');
            void notifyOwnerSafely(
                { ownerType: 'RESTAURANT', ownerId: String(restaurantId) },
                {
                    title: online ? 'You are online now' : 'You are offline now',
                    body: online
                        ? 'Your opening time has started, so new orders can come in.'
                        : 'Your closing time has come, so new orders are paused.',
                    data: { type: 'restaurant_auto_availability', isAcceptingOrders: String(online) },
                },
            ).catch(() => {});
        } catch {
            /* the push is a nicety; the toggle has already changed */
        }
    }
    return flipped;
}
