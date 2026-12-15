import mongoose from 'mongoose';
import { FoodUser } from '../../../core/users/user.model.js';
import { ValidationError } from '../../../core/auth/errors.js';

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
    };
    cachedAt = Date.now();
    return cache;
}

export async function saveLaunchingSoon({ mode, title, message } = {}) {
    const current = await getLaunchingSoon();
    const next = { mode: mode === undefined ? current.mode : String(mode), title: current.title, message: current.message };
    if (!LAUNCHING_SOON_MODES.includes(next.mode)) throw new ValidationError(`mode must be one of ${LAUNCHING_SOON_MODES.join(', ')}`);
    if (title !== undefined) next.title = String(title).trim() || 'Launching Soon';
    if (message !== undefined) next.message = String(message).trim() || current.message;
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

/** Public answer for whoever is asking (token optional). Fails open: any problem means "not blocked". */
export async function launchingSoonStatusFor(principal) {
    const setting = await getLaunchingSoon();
    let createdAt = null;
    if (setting.mode === 'new_users' && principal?.userId && mongoose.Types.ObjectId.isValid(String(principal.userId))) {
        const u = await FoodUser.findById(principal.userId).select('createdAt').lean();
        createdAt = u?.createdAt || null;
    }
    const blocked = isBlocked(setting, principal?.role, createdAt);
    return blocked ? { blocked: true, title: setting.title, message: setting.message } : { blocked: false };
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
