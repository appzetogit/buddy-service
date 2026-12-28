import { getRedisClient } from '../config/redis.js';
import { logger } from '../utils/logger.js';
import { config } from '../config/env.js';

const MEMORY_CACHE_MAX = Number(process.env.MEMORY_CACHE_MAX_ENTRIES || 500);
const memoryStore = new Map();
const inflight = new Map(); // key -> Promise<string|null> of the request currently computing it

function patternToRegex(pattern) {
    const escaped = String(pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escaped.replace(/\*/g, '.*')}$`);
}

function pruneMemoryStore() {
    const now = Date.now();
    for (const [key, entry] of memoryStore.entries()) {
        if (!entry || entry.expiresAt <= now) {
            memoryStore.delete(key);
        }
    }
    if (memoryStore.size <= MEMORY_CACHE_MAX) return;
    const overflow = memoryStore.size - MEMORY_CACHE_MAX;
    const keys = memoryStore.keys();
    for (let i = 0; i < overflow; i += 1) {
        const next = keys.next();
        if (next.done) break;
        memoryStore.delete(next.value);
    }
}

async function getMemoryCached(key) {
    const entry = memoryStore.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
        memoryStore.delete(key);
        return null;
    }
    return entry.body;
}

function setMemoryCached(key, body, ttlInSeconds) {
    pruneMemoryStore();
    memoryStore.set(key, {
        body,
        expiresAt: Date.now() + ttlInSeconds * 1000,
    });
}

function invalidateMemoryByPattern(pattern) {
    const regex = patternToRegex(pattern);
    let count = 0;
    for (const key of memoryStore.keys()) {
        if (regex.test(key)) {
            memoryStore.delete(key);
            count += 1;
        }
    }
    return count;
}

async function scanDeleteRedisKeys(redis, pattern) {
    let cursor = 0;
    let deleted = 0;
    do {
        const reply = await redis.scan(cursor, { MATCH: pattern, COUNT: 100 });
        cursor = Number(reply.cursor);
        const keys = reply.keys || [];
        if (keys.length > 0) {
            await redis.del(keys);
            deleted += keys.length;
        }
    } while (cursor !== 0);
    return deleted;
}

/**
 * Higher-order function to create a caching middleware.
 * Uses Redis when enabled; falls back to in-process memory cache otherwise.
 * @param {number} ttlInSeconds - Time to live for the cache in seconds.
 * @param {string} prefix - Optional key prefix for Redis (e.g. 'restaurants').
 * @returns {import('express').RequestHandler}
 */
export const cacheResponse = (ttlInSeconds = 300, prefix = 'api_cache', options = {}) => {
    return async (req, res, next) => {
        if (req.method !== 'GET') return next();

        const key = `${prefix}:${req.method}:${options.roundCoords ? roundedCoordsUrl(req.originalUrl || req.url) : (req.originalUrl || req.url)}`;
        const redis = config.redisEnabled ? getRedisClient() : null;
        const redisReady = Boolean(redis?.isReady);

        try {
            // The body is cached as the JSON TEXT and sent back as-is: the old HIT path did
            // JSON.parse + res.json (stringify again) on every request, which for 60-120 KB
            // lists was the main CPU cost of a cache hit.
            const cachedText = redisReady ? await redis.get(key) : await getMemoryCached(key);
            if (cachedText) {
                res.setHeader('X-Cache', 'HIT');
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                return res.send(typeof cachedText === 'string' ? cachedText : JSON.stringify(cachedText));
            }

            // Single-flight: when many requests miss the same key at once (cache expiry, restart, first
            // visit) only the first one runs the handler; the others wait for its answer. Without this a
            // burst of N users recomputes the same heavy list N times (restaurants list: 3.9 s average
            // at 48 concurrent cold requests in the profile run).
            const flightKey = `${redisReady ? 'r' : 'm'}:${key}`;
            const pending = inflight.get(flightKey);
            if (pending) {
                const text = await pending;
                if (text) {
                    res.setHeader('X-Cache', 'COALESCED');
                    res.setHeader('Content-Type', 'application/json; charset=utf-8');
                    return res.send(text);
                }
                return next(); // the leader failed / answered with an error: compute on our own
            }
            let finishFlight;
            const flight = new Promise((resolve) => { finishFlight = resolve; });
            inflight.set(flightKey, flight);
            let flightDone = false;
            const endFlight = (text) => {
                if (flightDone) return;
                flightDone = true;
                inflight.delete(flightKey);
                finishFlight(text);
            };
            res.on('close', () => endFlight(null));
            setTimeout(() => endFlight(null), 20000).unref?.();

            const originalJson = res.json.bind(res);
            res.json = (body) => {
                if (res.statusCode < 400) {
                    res.setHeader('X-Cache', 'MISS');
                    const text = JSON.stringify(body);
                    if (redisReady) {
                        redis.set(key, text, { EX: ttlInSeconds })
                            .catch((err) => logger.error(`Redis caching failed for ${key}: ${err.message}`));
                    } else {
                        setMemoryCached(key, text, ttlInSeconds);
                    }
                    endFlight(text);
                } else {
                    endFlight(null);
                }
                return originalJson(body);
            };

            next();
        } catch (err) {
            logger.warn(`Cache middleware error: ${err.message}`);
            next();
        }
    };
};

/**
 * Cache key helper: lat/lng (also latitude/longitude) rounded to 3 decimals (~110 m) so customers
 * standing in the same street share one cached answer instead of every GPS jitter missing the cache.
 */
function roundedCoordsUrl(url) {
    return String(url).replace(/([?&](?:lat|lng|latitude|longitude)=)(-?\d+\.?\d*)/gi, (_m, head, num) => `${head}${Number(num).toFixed(3)}`);
}

/**
 * Express middleware: after any successful write (POST/PUT/PATCH/DELETE) under the router it is
 * mounted on, drop every cached response whose key starts with `prefixPattern` (e.g. 'qc_*').
 * Debounced so a burst of seller/admin writes triggers one scan, not hundreds.
 */
export const invalidateCacheOnWrite = (prefixPattern, minGapMs = 3000) => {
    let last = 0;
    let trailing = null;
    return (req, res, next) => {
        if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
        res.on('finish', () => {
            if (res.statusCode >= 400) return;
            const now = Date.now();
            if (now - last >= minGapMs) {
                last = now;
                invalidateCache(prefixPattern);
                return;
            }
            // inside the gap: one trailing clear so the last write of a burst is covered too
            if (!trailing) {
                trailing = setTimeout(() => { trailing = null; last = Date.now(); invalidateCache(prefixPattern); }, minGapMs);
            }
        });
        next();
    };
};

const ADMIN_SKIP_RE = /\/(bulk-template|bulk-export|menu-pdf|download-menu-pdf|invoice|bulk-upload|check-phone|check-email|geocode|reverse-geocode|geocode-place|live|ongoing|sos|telemetry|status)(\/|\?|$)/i;
const ADMIN_MASTER_RE = /\/(zones|categories|vehicle-types|settings|commissions|banners|faqs|faq-categories|preferences|goods-types|airports|service-locations|payment-methods|general-settings|delivery-settings|fee-settings|peak-hour-rules|display-order|permissions|admin-management|offer-banners|offer-sections|home-tiles|experience)(\/|\?|$)/i;
const ADMIN_STATS_RE = /\/(dashboard|dashboard-stats|stats|analytics|reports|finance|summary|activity-summary)(\/|\?|$)/i;

/**
 * Drop-in router middleware for Admin panels (Food, Quick Commerce, Taxi):
 * - Caches JSON GET responses in Redis/memory with single-flight coalescing.
 * - Auto-invalidates the module's admin cache on any successful POST/PUT/PATCH/DELETE.
 */
export const withAdminCache = ({ prefix = 'admin_cache', getScope } = {}) => {
    const invalidator = invalidateCacheOnWrite(`${prefix}:*`, 300);
    return (req, res, next) => {
        if (req.method !== 'GET') {
            return invalidator(req, res, next);
        }
        const pathOnly = String(req.path || req.originalUrl || '');
        if (
            ADMIN_SKIP_RE.test(pathOnly) ||
            req.query?.nocache === '1' ||
            req.headers['x-no-cache'] === 'true'
        ) {
            return next();
        }
        const ttl = ADMIN_MASTER_RE.test(pathOnly)
            ? 120
            : ADMIN_STATS_RE.test(pathOnly)
                ? 30
                : 20;
        const scope = typeof getScope === 'function' ? String(getScope(req) || 'global') : '';
        const scopedPrefix = scope ? `${prefix}:${scope}` : prefix;
        return cacheResponse(ttl, scopedPrefix)(req, res, next);
    };
};

/**
 * Clear cache by pattern (e.g. 'restaurants:*')
 * @param {string} pattern - Redis glob pattern for keys to delete.
 */
export const invalidateCache = async (pattern) => {
    const memoryDeleted = invalidateMemoryByPattern(pattern);

    if (!config.redisEnabled) {
        if (memoryDeleted > 0) {
            logger.info(`Invalidated ${memoryDeleted} in-memory cache keys matching: ${pattern}`);
        }
        return;
    }

    const redis = getRedisClient();
    if (!redis || !redis.isReady) {
        if (memoryDeleted > 0) {
            logger.info(`Invalidated ${memoryDeleted} in-memory cache keys matching: ${pattern}`);
        }
        return;
    }

    try {
        const redisDeleted = await scanDeleteRedisKeys(redis, pattern);
        const total = memoryDeleted + redisDeleted;
        if (total > 0) {
            logger.info(`Invalidated ${total} cache keys matching: ${pattern}`);
        }
    } catch (err) {
        logger.error(`Cache invalidation error: ${err.message}`);
    }
};
