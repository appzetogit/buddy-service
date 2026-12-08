import express from 'express';
import { LandingPage } from '../models/landingPage.model.js';

const UNSAFE_URL = /^\s*(javascript|data|vbscript):/i;

/** Keeps plain JSON only and drops script links: this content is shown to every visitor. */
export function cleanContent(value, depth = 0) {
    if (depth > 6) return null;
    if (typeof value === 'string') return UNSAFE_URL.test(value) ? '' : value.slice(0, 2000);
    if (typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.slice(0, 30).map((v) => cleanContent(v, depth + 1));
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value)
            .filter(([key]) => /^[a-zA-Z][a-zA-Z0-9]*$/.test(key))
            .map(([key, v]) => [key, cleanContent(v, depth + 1)]));
    }
    return null;
}

const read = async (req, res, next) => {
    try {
        const doc = await LandingPage.findOne({ key: 'default' }).lean();
        res.json({ success: true, data: { content: doc?.content || null } });
    } catch (err) {
        next(err);
    }
};

// Public: the landing page itself. Mounted at /v1/common/landing-page.
export const landingPagePublicRouter = express.Router();
landingPagePublicRouter.get('/', read);

// Admin (auth applied where mounted). Mounted at /v1/common/admin/landing-page.
export const landingPageAdminRouter = express.Router();
landingPageAdminRouter.get('/', read);
landingPageAdminRouter.put('/', async (req, res, next) => {
    try {
        const raw = req.body?.content;
        // null = back to the default page.
        if (raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) {
            return res.status(400).json({ success: false, message: 'content must be an object' });
        }
        const content = raw === null ? null : cleanContent(raw);
        await LandingPage.updateOne({ key: 'default' }, { $set: { content } }, { upsert: true });
        res.json({ success: true, data: { content } });
    } catch (err) {
        next(err);
    }
});
