import { riderReleaseAt } from './order-lifecycle.policy.js';
import { DispatchWaitSettings } from '../../delivery/models/dispatchWaitSettings.model.js';

const DEFAULTS = { foodNoDriverMinutes: 8, queueEnabled: true, queueMaxMinutes: 60 };
const LIMITS = { foodNoDriverMinutes: [1, 120], queueMaxMinutes: [10, 360] };

let cache = null;
let cachedAt = 0;

export async function getDispatchWaitSettings() {
    if (cache && Date.now() - cachedAt < 15000) return cache;
    const doc = await DispatchWaitSettings.findOne({ key: 'default' }).lean();
    cache = Object.fromEntries(Object.entries(DEFAULTS).map(([key, value]) => [key, doc?.[key] ?? value]));
    cachedAt = Date.now();
    return cache;
}

export async function saveDispatchWaitSettings(body = {}) {
    const update = {};
    if (body.queueEnabled !== undefined) update.queueEnabled = body.queueEnabled === true;
    for (const [key, [min, max]] of Object.entries(LIMITS)) {
        if (body[key] === undefined) continue;
        const value = Number(body[key]);
        if (body[key] === '' || !Number.isFinite(value) || value < min || value > max) {
            throw Object.assign(new Error(`${key} must be between ${min} and ${max}`), { statusCode: 400 });
        }
        update[key] = value;
    }
    await DispatchWaitSettings.updateOne({ key: 'default' }, { $set: update }, { upsert: true });
    cache = null;
    return getDispatchWaitSettings();
}

/** How long a Food order may hunt for a rider: the admin's no-driver time, or the longer queue time when the customer chose to wait. */
export const foodHuntLimitMs = (order, s) =>
    (order?.dispatch?.queuedForDriver ? s.queueMaxMinutes : s.foodNoDriverMinutes) * 60 * 1000;

/** When this order actually started looking for a rider (a scheduled order starts when it opens to riders, not at checkout). */
export function huntStartedAt(order) {
    const times = [new Date(order.createdAt).getTime()];
    for (const h of Array.isArray(order.statusHistory) ? order.statusHistory : []) {
        if (h?.to === 'created' && h?.at) times.push(new Date(h.at).getTime());
    }
    const releaseAt = riderReleaseAt(order);
    if (releaseAt != null) times.push(new Date(order.dispatch?.riderReleasedAt || releaseAt).getTime());
    return Math.max(...times.filter(Number.isFinite));
}

/** True while the order is still inside its allowed hunt time, so the attempt cap must not cancel it yet. */
export async function stillInsideHuntWindow(order) {
    return Date.now() - huntStartedAt(order) < foodHuntLimitMs(order, await getDispatchWaitSettings());
}
