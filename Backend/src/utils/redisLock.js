import crypto from 'crypto';
import { getRedisClient } from '../config/redis.js';

/**
 * Runs `fn` only if no other process holds the lock `name` (Redis SET NX PX). Lets the same timer job run
 * in several processes without doing the work twice. No Redis (or Redis error) = run anyway, which is
 * the same as today's single-process behaviour. The lock expires by itself after `ttlMs`.
 */
export async function withLock(name, ttlMs, fn, getClient = getRedisClient) {
    const redis = getClient();
    if (!redis?.isOpen) return fn();
    const token = crypto.randomUUID();
    const key = `lock:${name}`;
    let got;
    try {
        got = await redis.set(key, token, { NX: true, PX: ttlMs });
    } catch {
        return fn();
    }
    if (!got) return undefined;
    try {
        return await fn();
    } finally {
        // Release only our own lock (it may have expired and been taken by someone else).
        try { if ((await redis.get(key)) === token) await redis.del(key); } catch { /* expires by itself */ }
    }
}
