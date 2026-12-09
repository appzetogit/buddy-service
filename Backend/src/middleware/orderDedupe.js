import crypto from 'crypto';
import { getRedisClient } from '../config/redis.js';

/**
 * Stops a double tap / client retry from placing the same order twice: an identical request body from
 * the same user (or IP) inside `ttlSec` is refused with 409. The key is released as soon as the first
 * request fails, so a customer can fix the problem and retry straight away. No Redis = no check.
 */
export const orderDedupe = (ttlSec = 5, getClient = getRedisClient) => async (req, res, next) => {
    const redis = getClient();
    if (!redis?.isOpen) return next();
    try {
        const who = req.user?.userId || req.headers['x-quick-session'] || req.ip;
        const digest = crypto.createHash('sha1').update(`${who}|${req.originalUrl}|${JSON.stringify(req.body || {})}`).digest('hex');
        const key = `order_dedupe:${digest}`;
        const first = await redis.set(key, '1', { NX: true, EX: ttlSec });
        if (!first) {
            return res.status(409).json({ success: false, message: 'Your order is already being placed. Please wait a few seconds.' });
        }
        res.on('finish', () => {
            if (res.statusCode >= 400) redis.del(key).catch(() => {});
        });
    } catch {
        // Never block ordering because the dedupe check failed.
    }
    return next();
};
