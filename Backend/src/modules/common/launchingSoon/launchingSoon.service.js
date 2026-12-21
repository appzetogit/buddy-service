import mongoose from 'mongoose';
import { FoodUser } from '../../../core/users/user.model.js';
import { NotFoundError, ValidationError } from '../../../core/auth/errors.js';
import { notifyOwnerSafely } from '../../../core/notifications/firebase.service.js';

/**
 * "Launching soon" gate for the CUSTOMER app only (drivers, sellers and restaurants are never gated).
 *   off        - nobody is gated
 *   new_users  - customers who registered AFTER the admin switched this on are gated; everyone who
 *                already had an account keeps using the app (enabledAt is the cut-off)
 *   all_users  - every customer, guests included
 * Switching it off frees everybody again, old and new.
 */
export const LAUNCHING_SOON_MODES = ['off', 'new_users', 'all_users'];

const schema = new mongoose.Schema(
    {
        scope: { type: String, default: 'customer', unique: true },
        mode: { type: String, enum: LAUNCHING_SOON_MODES, default: 'off' },
        enabledAt: { type: Date, default: null },
        title: { type: String, default: 'Launching Soon', trim: true, maxlength: 80 },
        message: {
            type: String,
            default: "We're getting everything ready for you. Hang tight, we'll be live very soon!",
            trim: true,
            maxlength: 300,
        },
        launchDate: { type: String, default: '' }, // 'YYYY-MM-DD', empty = no date shown
    },
    { collection: 'launching_soon_settings', timestamps: true },
);
const LaunchingSoon = mongoose.models.LaunchingSoon || mongoose.model('LaunchingSoon', schema);

let cache = null; // per process; an admin change is seen by every instance within CACHE_MS
let cachedAt = 0;
const CACHE_MS = 10 * 1000;

export async function getLaunchingSoon() {
    if (cache && Date.now() - cachedAt < CACHE_MS) return cache;
    const doc = (await LaunchingSoon.findOne({ scope: 'customer' }).lean()) || {};
    cache = {
        mode: doc.mode || 'off',
        enabledAt: doc.enabledAt || null,
        title: doc.title || 'Launching Soon',
        message: doc.message || "We're getting everything ready for you. Hang tight, we'll be live very soon!",
        launchDate: doc.launchDate || '',
    };
    cachedAt = Date.now();
    return cache;
}

/** 'YYYY-MM-DD' of a real day, or '' to show no date. */
export function cleanLaunchDate(value) {
    const s = String(value ?? '').trim();
    if (!s) return '';
    const d = new Date(`${s}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
        throw new ValidationError('Launch date must be a valid date (YYYY-MM-DD)');
    }
    return s;
}

export async function saveLaunchingSoon({ mode, title, message, launchDate } = {}) {
    const current = await getLaunchingSoon();
    const next = { mode: mode === undefined ? current.mode : String(mode), title: current.title, message: current.message };
    if (!LAUNCHING_SOON_MODES.includes(next.mode)) throw new ValidationError(`mode must be one of ${LAUNCHING_SOON_MODES.join(', ')}`);
    if (title !== undefined) next.title = String(title).trim() || 'Launching Soon';
    if (message !== undefined) next.message = String(message).trim() || current.message;
    if (launchDate !== undefined) next.launchDate = cleanLaunchDate(launchDate);
    if (next.title.length > 80) throw new ValidationError('Title is too long (max 80)');
    if (next.message.length > 300) throw new ValidationError('Message is too long (max 300)');

    // The cut-off moves to "now" every time "new users only" is switched ON, not on a text edit.
    next.enabledAt = next.mode === 'new_users' && current.mode !== 'new_users' ? new Date() : current.enabledAt;
    await LaunchingSoon.findOneAndUpdate({ scope: 'customer' }, { $set: next }, { upsert: true, new: true, setDefaultsOnInsert: true });
    cache = null;
    return getLaunchingSoon();
}

/** The rule itself, no I/O. `role` is the token role (any case), `userCreatedAt` the customer's signup time. */
export function isBlocked({ mode, enabledAt }, role, userCreatedAt) {
    if (mode !== 'new_users' && mode !== 'all_users') return false;
    const r = String(role || '').toLowerCase();
    if (r && r !== 'user' && r !== 'customer') return false; // partners and staff are never gated
    if (mode === 'all_users') return true;
    if (!r || !enabledAt || !userCreatedAt) return false; // guests and unknown accounts are not "new users"
    return new Date(userCreatedAt).getTime() >= new Date(enabledAt).getTime();
}

/** This customer is our Nth: customers who registered up to and including them. Null for a guest. */
async function userNumberOf(principal) {
    const id = String(principal?.userId || '');
    if (!mongoose.Types.ObjectId.isValid(id) || !(await FoodUser.exists({ _id: id }))) return null;
    return FoodUser.countDocuments({ _id: { $lte: new mongoose.Types.ObjectId(id) } }); // ids grow with signup time
}

/** Public answer for whoever is asking (token optional). Fails open: any problem means "not blocked". */
export async function launchingSoonStatusFor(principal) {
    const setting = await getLaunchingSoon();
    let createdAt = null;
    if (setting.mode === 'new_users' && principal?.userId && mongoose.Types.ObjectId.isValid(String(principal.userId))) {
        const u = await FoodUser.findById(principal.userId).select('createdAt').lean();
        createdAt = u?.createdAt || null;
    }
    const blocked = isBlocked(setting, principal?.role, createdAt);
    if (!blocked || (await isAllowed(principal))) return { blocked: false };
    const userNumber = await userNumberOf(principal).catch(() => null); // only a nicety: never frees a held customer
    return { blocked: true, title: setting.title, message: setting.message, launchDate: setting.launchDate || null, userNumber };
}

export async function launchingSoonPublicController(req, res) {
    res.set('Cache-Control', 'no-store');
    try {
        return res.status(200).json({ success: true, data: await launchingSoonStatusFor(req.user) });
    } catch {
        return res.status(200).json({ success: true, data: { blocked: false } });
    }
}

export async function launchingSoonAdminGet(req, res, next) {
    try {
        return res.status(200).json({ success: true, data: await getLaunchingSoon() });
    } catch (e) { next(e); }
}

export async function launchingSoonAdminSave(req, res, next) {
    try {
        return res.status(200).json({ success: true, message: 'Saved', data: await saveLaunchingSoon(req.body || {}) });
    } catch (e) { next(e); }
}

/**
 * "Request access" from a customer held on the Launching Soon screen. One row per customer; asking
 * again updates the note and the time. The admin sees them under Launching Soon.
 */
const requestSchema = new mongoose.Schema(
    {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodUser', required: true, unique: true },
        name: { type: String, default: '', trim: true },
        phone: { type: String, default: '', trim: true },
        note: { type: String, default: '', trim: true, maxlength: 300 },
        requestedAt: { type: Date, default: Date.now, index: true },
        allowedAt: { type: Date, default: null }, // set by the admin: this customer is no longer held
    },
    { collection: 'launching_soon_requests', timestamps: true },
);
const AccessRequest = mongoose.models.LaunchingSoonRequest || mongoose.model('LaunchingSoonRequest', requestSchema);

const customerId = (req) => {
    const id = String(req.user?.userId || '');
    const role = String(req.user?.role || '').toLowerCase();
    return mongoose.Types.ObjectId.isValid(id) && (role === 'user' || role === 'customer') ? id : null;
};

/** The admin let this one customer in, whatever the mode is. */
const isAllowed = async (principal) => {
    const id = customerId({ user: principal });
    return Boolean(id && (await AccessRequest.exists({ userId: id, allowedAt: { $ne: null } })));
};

/** GET: has this customer asked already. */
export async function launchingSoonRequestStatus(req, res, next) {
    try {
        const id = customerId(req);
        const row = id ? await AccessRequest.findOne({ userId: id }).select('requestedAt note').lean() : null;
        return res.status(200).json({ success: true, data: { requested: Boolean(row), requestedAt: row?.requestedAt || null } });
    } catch (e) { next(e); }
}

/** POST { note? }: record (or refresh) the request. */
export async function launchingSoonRequestSave(req, res, next) {
    try {
        const id = customerId(req);
        if (!id) throw new ValidationError('Log in as a customer to request access');
        const note = String(req.body?.note ?? '').trim();
        if (note.length > 300) throw new ValidationError('Message is too long (max 300)');
        const u = await FoodUser.findById(id).select('name phone countryCode').lean();
        const row = await AccessRequest.findOneAndUpdate(
            { userId: id },
            { $set: { name: u?.name || '', phone: u?.phone ? `${u.countryCode || ''}${u.phone}` : '', note, requestedAt: new Date() } },
            { upsert: true, new: true, setDefaultsOnInsert: true },
        ).lean();
        return res.status(200).json({ success: true, message: 'Request sent', data: { requested: true, requestedAt: row.requestedAt } });
    } catch (e) { next(e); }
}

/** Admin: { allowed: true } lets this customer in and tells them; { allowed: false } takes it back. */
export async function launchingSoonRequestAllow(req, res, next, notify = notifyOwnerSafely) {
    try {
        const { id } = req.params;
        const allowed = req.body?.allowed;
        if (!mongoose.Types.ObjectId.isValid(id)) throw new ValidationError('Invalid request id');
        if (typeof allowed !== 'boolean') throw new ValidationError('allowed must be true or false');
        // Only a real change matches, so a double click does not notify twice.
        const changed = await AccessRequest.findOneAndUpdate(
            { _id: id, allowedAt: allowed ? null : { $ne: null } },
            { $set: { allowedAt: allowed ? new Date() : null } },
            { new: true },
        ).lean();
        const row = changed || (await AccessRequest.findById(id).lean());
        if (!row) throw new NotFoundError('Request not found');
        if (changed && allowed) {
            void notify({ ownerType: 'USER', ownerId: row.userId }, {
                title: 'Your access is ready!',
                body: 'You can use the app now. Tap to open it.',
                data: { type: 'launching_soon_allowed' },
            });
        }
        return res.status(200).json({ success: true, message: allowed ? 'Customer allowed' : 'Access removed', data: row });
    } catch (e) { next(e); }
}

/** Admin: newest first, ?page=1&limit=50. */
export async function launchingSoonRequestsAdmin(req, res, next) {
    try {
        const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
        const page = Math.max(1, Number(req.query.page) || 1);
        const [items, total] = await Promise.all([
            AccessRequest.find().sort({ requestedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            AccessRequest.countDocuments(),
        ]);
        return res.status(200).json({ success: true, data: { items, total, page, limit } });
    } catch (e) { next(e); }
}
