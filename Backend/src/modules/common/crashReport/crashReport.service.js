import crypto from 'node:crypto';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { FoodUser } from '../../../core/users/user.model.js';
import { FoodRestaurant } from '../../food/restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner } from '../../food/delivery/models/deliveryPartner.model.js';
import { Seller } from '../../quick-commerce/seller/models/seller.model.js';
import { Driver } from '../../taxi/driver/models/Driver.js';
import { ValidationError } from '../../../core/auth/errors.js';
import { logger } from '../../../utils/logger.js';

/**
 * Crash reports from the four mobile apps, shown in Admin > Crash Reports.
 * MongoDB deletes each report 30 days after it arrives (TTL index).
 */
export const CRASH_APPS = ['user', 'driver', 'seller', 'restaurant'];
export const MAX_BATCH = 20;
const RETENTION_SECONDS = 30 * 24 * 60 * 60;

const str = { type: String, default: '' };
const schema = new mongoose.Schema(
    {
        app: { type: String, enum: CRASH_APPS, required: true },
        platform: str, appVersion: str, buildNumber: str, deviceModel: str, osVersion: str, network: str,
        errorType: str, message: str, stack: str, screen: str, action: str,
        fatal: { type: Boolean, default: false },
        userId: str, role: str, userName: str, userPhone: str,
        // true only when the account came from a valid login token, not from what the app claimed
        verified: { type: Boolean, default: false },
        ip: str,
        fingerprint: str,
        occurredAt: Date,
    },
    { collection: 'crash_reports', timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });
schema.index({ app: 1, createdAt: -1 });
schema.index({ fingerprint: 1, createdAt: -1 });
export const CrashReport = mongoose.models.CrashReport || mongoose.model('CrashReport', schema);

const clip = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');

/** Same bug = same id: line numbers and ids are blanked so one crash groups across devices. */
export function fingerprintOf({ app, errorType, message, stack }) {
    const top = String(stack || message || '').split('\n').slice(0, 4).join('\n').replace(/0x[0-9a-f]+|\d+/gi, '#');
    return crypto.createHash('sha1').update(`${app}|${errorType}|${top}`).digest('hex').slice(0, 16);
}

/** Untrusted input -> stored fields. Returns null for a report that cannot be used. No I/O. */
export function cleanReport(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const app = clip(raw.app, 20).toLowerCase();
    const message = clip(raw.message, 2000);
    const stack = clip(raw.stack, 12000);
    if (!CRASH_APPS.includes(app) || (!message && !stack)) return null;
    const at = new Date(raw.occurredAt || Date.now());
    const doc = {
        app, message, stack,
        errorType: clip(raw.errorType, 200) || 'Error',
        platform: clip(raw.platform, 20).toLowerCase(),
        appVersion: clip(raw.appVersion, 40),
        buildNumber: clip(raw.buildNumber, 40),
        deviceModel: clip(raw.deviceModel, 100),
        osVersion: clip(raw.osVersion, 60),
        network: clip(raw.network, 20),
        screen: clip(raw.screen, 200),
        action: clip(raw.action, 500),
        fatal: raw.fatal === true || raw.fatal === 'true',
        occurredAt: Number.isNaN(at.getTime()) || at > new Date() ? new Date() : at,
    };
    doc.fingerprint = fingerprintOf(doc);
    return doc;
}

const PROFILE = {
    user: [[FoodUser, 'name', 'phone']],
    driver: [[FoodDeliveryPartner, 'name', 'phone'], [Driver, 'name', 'phone']],
    seller: [[Seller, 'shopName', 'phone']],
    restaurant: [[FoodRestaurant, 'restaurantName', 'ownerPhone']],
};

async function identify(app, principal, claimed) {
    const userId = String(principal?.userId || '');
    if (mongoose.Types.ObjectId.isValid(userId)) {
        for (const [Model, nameKey, phoneKey] of PROFILE[app]) {
            const doc = await Model.findById(userId).select(`${nameKey} ${phoneKey}`).lean();
            if (doc) {
                return { userId, role: String(principal.role || ''), userName: String(doc[nameKey] || ''), userPhone: String(doc[phoneKey] || ''), verified: true };
            }
        }
    }
    // Logged out or expired token: keep what the app says, marked unverified.
    return { userId: clip(claimed?.userId, 40), userName: clip(claimed?.userName, 100), userPhone: clip(claimed?.userPhone, 20), role: userId ? String(principal.role || '') : '', verified: false };
}

export const crashReportLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many crash reports, try again in a minute' },
});

/** POST body: one report, or { reports: [...] } for reports queued while offline. */
export async function crashReportIngest(req, res, next) {
    try {
        const list = (Array.isArray(req.body?.reports) ? req.body.reports : [req.body]).slice(0, MAX_BATCH);
        const docs = [];
        const who = new Map();
        for (const raw of list) {
            const doc = cleanReport(raw);
            if (!doc) continue;
            const key = `${doc.app}|${raw.userId || ''}`;
            if (!who.has(key)) who.set(key, await identify(doc.app, req.user, raw));
            docs.push({ ...doc, ...who.get(key), ip: req.ip });
        }
        if (!docs.length) throw new ValidationError(`app (${CRASH_APPS.join('/')}) and message or stack are required`);
        await CrashReport.insertMany(docs);
        return res.status(201).json({ success: true, data: { saved: docs.length } });
    } catch (e) {
        logger.warn(`crash report rejected: ${e.message}`);
        next(e);
    }
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function crashReportAdminList(req, res, next) {
    try {
        const { app, fatal, search, fingerprint } = req.query;
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
        const filter = {};
        if (CRASH_APPS.includes(app)) filter.app = app;
        if (fatal === 'true') filter.fatal = true;
        if (fingerprint) filter.fingerprint = clip(fingerprint, 40);
        const q = clip(search, 80);
        if (q) {
            const rx = new RegExp(escapeRegex(q), 'i');
            filter.$or = ['userName', 'userPhone', 'userId', 'ip', 'message', 'errorType', 'screen'].map((k) => ({ [k]: rx }));
        }
        const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const [items, total, byApp, last24h, top] = await Promise.all([
            CrashReport.find(filter).select('-stack').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            CrashReport.countDocuments(filter),
            CrashReport.aggregate([{ $group: { _id: '$app', count: { $sum: 1 } } }]),
            CrashReport.countDocuments({ createdAt: { $gte: dayAgo } }),
            CrashReport.aggregate([
                { $match: filter },
                { $sort: { createdAt: -1 } },
                { $group: { _id: '$fingerprint', count: { $sum: 1 }, app: { $first: '$app' }, errorType: { $first: '$errorType' }, message: { $first: '$message' }, lastSeen: { $first: '$createdAt' }, users: { $addToSet: '$userId' } } },
                { $sort: { count: -1 } },
                { $limit: 5 },
                { $project: { count: 1, app: 1, errorType: 1, message: 1, lastSeen: 1, users: { $size: { $setDifference: ['$users', ['']] } } } },
            ]),
        ]);
        const counts = Object.fromEntries(CRASH_APPS.map((a) => [a, byApp.find((x) => x._id === a)?.count || 0]));
        return res.status(200).json({ success: true, data: { items, total, page, pages: Math.ceil(total / limit) || 1, counts, last24h, top } });
    } catch (e) { next(e); }
}

export async function crashReportAdminGet(req, res, next) {
    try {
        const doc = mongoose.Types.ObjectId.isValid(req.params.id) ? await CrashReport.findById(req.params.id).lean() : null;
        if (!doc) return res.status(404).json({ success: false, message: 'Report not found' });
        return res.status(200).json({ success: true, data: doc });
    } catch (e) { next(e); }
}
