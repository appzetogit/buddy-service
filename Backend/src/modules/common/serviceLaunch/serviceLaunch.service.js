import mongoose from 'mongoose';
import { ValidationError } from '../../../core/auth/errors.js';
import { sendError, sendResponse } from '../../../utils/response.js';
import { cleanLaunchDate } from '../launchingSoon/launchingSoon.service.js';

/**
 * One customer service (a tab of the app) can be "coming soon" while the others work.
 * Separate from "Launching Soon", which holds customers out of the whole app.
 * The keys are those of the home screen cards.
 */
export const SERVICE_NAMES = { food: 'Food', quick_commerce: 'Marketplace', taxi: 'Taxi', parcel: 'Parcel' };
const DEFAULT_MESSAGE = "We're getting this ready for you. It will be live very soon!";

const schema = new mongoose.Schema(
    {
        service: { type: String, enum: Object.keys(SERVICE_NAMES), required: true, unique: true },
        comingSoon: { type: Boolean, default: false },
        title: { type: String, default: '', trim: true, maxlength: 80 },
        message: { type: String, default: '', trim: true, maxlength: 300 },
        launchDate: { type: String, default: '' }, // 'YYYY-MM-DD', empty = no date shown
    },
    { collection: 'service_launch_settings', timestamps: true },
);
const ServiceLaunch = mongoose.models.ServiceLaunch || mongoose.model('ServiceLaunch', schema);

let cache = null; // per process; an admin change is seen by every instance within CACHE_MS
let cachedAt = 0;
const CACHE_MS = 10 * 1000;

/** { food: { comingSoon, title, message, launchDate }, ... } for all four services. */
export async function getServiceLaunch() {
    if (cache && Date.now() - cachedAt < CACHE_MS) return cache;
    const saved = new Map((await ServiceLaunch.find().lean()).map((row) => [row.service, row]));
    cache = Object.fromEntries(Object.entries(SERVICE_NAMES).map(([key, name]) => {
        const row = saved.get(key) || {};
        return [key, {
            comingSoon: row.comingSoon === true,
            title: row.title || `${name} is coming soon`,
            message: row.message || DEFAULT_MESSAGE,
            launchDate: row.launchDate || '',
        }];
    }));
    cachedAt = Date.now();
    return cache;
}

/** An empty title or message goes back to the standard text. */
export async function saveServiceLaunch(service, { comingSoon, title, message, launchDate } = {}) {
    if (!Object.hasOwn(SERVICE_NAMES, String(service))) throw new ValidationError('Unknown service');
    const next = {
        comingSoon: comingSoon === true,
        title: String(title ?? '').trim(),
        message: String(message ?? '').trim(),
        launchDate: cleanLaunchDate(launchDate),
    };
    if (next.title.length > 80) throw new ValidationError('Title is too long (max 80)');
    if (next.message.length > 300) throw new ValidationError('Message is too long (max 300)');
    await ServiceLaunch.findOneAndUpdate({ service }, { $set: next }, { upsert: true });
    cache = null;
    return getServiceLaunch();
}

/** Customer app: texts only for a service that is held. Fails open: on a problem every service is open. */
export async function serviceLaunchPublic(_req, res) {
    res.set('Cache-Control', 'no-store');
    const all = await getServiceLaunch().catch(() => ({}));
    const services = Object.fromEntries(Object.keys(SERVICE_NAMES).map((key) => [
        key,
        all[key]?.comingSoon ? { ...all[key], launchDate: all[key].launchDate || null } : { comingSoon: false },
    ]));
    return sendResponse(res, 200, 'OK', { services });
}

export async function serviceLaunchAdminGet(_req, res, next) {
    try {
        return sendResponse(res, 200, 'OK', { services: await getServiceLaunch() });
    } catch (e) { next(e); }
}

export async function serviceLaunchAdminSave(req, res, next) {
    try {
        return sendResponse(res, 200, 'Saved', { services: await saveServiceLaunch(req.params.service, req.body || {}) });
    } catch (e) { next(e); }
}

/**
 * Route guard for placing a NEW order / ride: an app version without the screen must not be able to order
 * either. Orders already running are not touched. `service` is a key or a function of the request.
 */
export const refuseIfComingSoon = (service) => async (req, res, next) => {
    try {
        const s = (await getServiceLaunch())[typeof service === 'function' ? service(req) : service];
        if (s?.comingSoon) return sendError(res, 403, `${s.title}. ${s.message}`, 'SERVICE_COMING_SOON');
    } catch { /* fails open, like the screen */ }
    return next();
};
