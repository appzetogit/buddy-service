import { verifyAccessToken, verifySellerRegistrationToken } from './token.util.js';
import { healDriverClaims } from './driverClaims.js';
import { sendError } from '../../utils/response.js';
import { FoodUser } from '../users/user.model.js';
import { FoodRestaurant } from '../../modules/food/restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner } from '../../modules/food/delivery/models/deliveryPartner.model.js';
import { BuddyIdentity } from '../identity/buddyIdentity.model.js';
import { Seller } from '../../modules/quick-commerce/seller/models/seller.model.js';
import { isRestaurantBanned } from '../../modules/food/restaurant/utils/restaurantBan.util.js';

export const requireAdmin = (req, res, next) => {
    if (req.user?.role !== 'ADMIN') {
        return sendError(res, 403, 'Admin access required');
    }
    next();
};

/** Seller onboarding/profile APIs accept a full seller session or a short-lived OTP registration token. */
export const sellerProfileAuth = (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;

    if (!token) {
        return sendError(res, 401, 'Authentication token missing');
    }

    try {
        let decoded;
        try {
            decoded = verifySellerRegistrationToken(token);
        } catch {
            decoded = verifyAccessToken(token);
        }

        if (decoded?.purpose === 'seller_onboarding') {
            const phoneDigits = String(decoded.phone || decoded.phoneLast10 || '').replace(/\D/g, '');
            const phoneLast10 = String(decoded.phoneLast10 || phoneDigits).replace(/\D/g, '').slice(-10);
            if (!phoneLast10) {
                return sendError(res, 401, 'Invalid seller registration token');
            }
            req.sellerOnboarding = { phone: phoneDigits || phoneLast10, phoneDigits: phoneDigits || phoneLast10, phoneLast10 };
            req.user = { role: 'SELLER' };
            return next();
        }

        if (decoded.role === 'SELLER' && decoded.userId) {
            req.user = { userId: decoded.userId, role: decoded.role };
            return next();
        }

        return sendError(res, 403, 'Seller access required');
    } catch {
        return sendError(res, 401, 'Invalid or expired token');
    }
};

/** Sets req.user when a valid Bearer token is present; continues without error when absent. */
export const optionalAuthMiddleware = (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;
    if (!token) return next();

    try {
        const decoded = verifyAccessToken(token);
        req.user = { userId: decoded.userId, role: decoded.role };
    } catch {
        // Ignore invalid tokens for public endpoints
    }
    return next();
};

// Short-lived "is this account still active" cache. Every authenticated request used to cost one MongoDB
// findById (apps poll constantly). A deactivated / banned account is now locked out within ~10 s instead
// of instantly. Per process, capped, no cross-process state needed.
const ACTIVE_TTL_MS = Number(process.env.AUTH_ACTIVE_CACHE_MS || 10000);
const activeCache = new Map();
const activeCacheGet = (k) => {
    const e = activeCache.get(k);
    if (!e) return null;
    if (e.exp <= Date.now()) { activeCache.delete(k); return null; }
    return e;
};
const activeCacheSet = (k, ok) => {
    if (ACTIVE_TTL_MS <= 0) return;
    if (activeCache.size > 20000) activeCache.clear();
    activeCache.set(k, { ok, exp: Date.now() + ACTIVE_TTL_MS });
};

export const invalidateDriverActiveCache = (id) => {
    if (!id) return;
    activeCache.delete(`D:${String(id)}`);
};

export const authMiddleware = (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;

    if (!token) {
        return sendError(res, 401, 'Authentication token missing');
    }

    try {
        const decoded = verifyAccessToken(token);
        req.user = {
            userId: decoded.userId,
            role: decoded.role
        };
        if (decoded.role === 'USER') {
            // Enforce active status in real-time - deactivated users are logged out on next request.
            const cachedUser = activeCacheGet(`U:${decoded.userId}`);
            if (cachedUser?.ok) return next();
            FoodUser.findById(decoded.userId).select('isActive').lean().then((doc) => {
                if (!doc || doc.isActive === false) {
                    return sendError(res, 401, 'User account is deactivated');
                }
                activeCacheSet(`U:${decoded.userId}`, true);
                next();
            }).catch(() => sendError(res, 503, 'Service temporarily unavailable. Please retry.')); // not 401: a DB hiccup must not log the person out
            return;
        }
        if (decoded.role === 'RESTAURANT') {
            const cachedRest = activeCacheGet(`R:${decoded.userId}`);
            if (cachedRest?.ok) return next();
            FoodRestaurant.findById(decoded.userId).select('status isActive rejectionReason bannedAt').lean().then((doc) => {
                if (!doc || isRestaurantBanned(doc)) {
                    return sendError(res, 403, 'Restaurant account has been banned');
                }
                activeCacheSet(`R:${decoded.userId}`, true);
                next();
            }).catch(() => sendError(res, 503, 'Service temporarily unavailable. Please retry.')); // not 401: a DB hiccup must not log the person out
            return;
        }
        if (decoded.role === 'DRIVER' || decoded.role === 'DELIVERY_PARTNER') {
            healDriverClaims(decoded).then(async (claims) => {
                req.user.userId = claims.userId;
                const cacheKey = `D:${claims.userId}`;
                const cachedDriver = activeCacheGet(cacheKey);
                if (cachedDriver?.ok) return next();

                const partner = await FoodDeliveryPartner.findById(claims.userId).select('isActive identityId').lean();
                const identId = partner?.identityId || decoded.identityId;
                const identity = identId
                    ? await BuddyIdentity.findById(identId).select('isActive').lean()
                    : null;

                if (partner?.isActive === false || identity?.isActive === false) {
                    return sendError(res, 401, 'Your account has been deactivated by admin. Please contact support.');
                }
                activeCacheSet(cacheKey, true);
                next();
            }).catch(() => sendError(res, 503, 'Service temporarily unavailable. Please retry.'));
            return;
        }
        if (decoded.role === 'SELLER' && decoded.userId) { // no userId = still registering
            // A deleted seller is signed out on the next request, not when the token runs out.
            if (activeCacheGet(`S:${decoded.userId}`)?.ok) return next();
            Seller.findById(decoded.userId).select('accountStatus').lean().then((doc) => {
                if (doc?.accountStatus === 'deleted') return sendError(res, 401, 'Your account has been deleted. Please contact support.');
                activeCacheSet(`S:${decoded.userId}`, true);
                next();
            }).catch(() => sendError(res, 503, 'Service temporarily unavailable. Please retry.'));
            return;
        }
        return next();
    } catch (error) {
        return sendError(res, 401, 'Invalid or expired token');
    }
};
