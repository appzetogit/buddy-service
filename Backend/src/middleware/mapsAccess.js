import { config } from '../config/env.js';

const ALLOWED_MAPS_CLIENT_ORIGINS = [
    'https://sooperbuddy.in',
    'https://www.sooperbuddy.in',
    'http://localhost:5173',
    'http://localhost:3000',
    ...(Array.isArray(config.corsOrigin)
        ? config.corsOrigin
        : config.corsOrigin && config.corsOrigin !== '*'
            ? [config.corsOrigin]
            : []),
];

const isAllowedMapsClientOrigin = (value = '') => {
    const normalized = String(value || '').trim().replace(/\/$/, '');
    if (!normalized) return false;
    return ALLOWED_MAPS_CLIENT_ORIGINS.some((pattern) => {
        if (typeof pattern === 'string') {
            const p = pattern.trim().replace(/\/$/, '');
            return p && (normalized === p || normalized.startsWith(`${p}/`));
        }
        return pattern.test(normalized);
    });
};

/**
 * Restricts the maps proxy to verified authenticated clients (`req.user` set by
 * `optionalAuthMiddleware` only after JWT verification succeeds) or trusted
 * first-party web origins. Arbitrary unverified Bearer tokens are rejected.
 */
export const requireMapsApiAccess = (req, res, next) => {
    const hasVerifiedAuth = Boolean(req.user?.userId || req.user?.identityId || req.auth?.sub);
    const fromApp = isAllowedMapsClientOrigin(req.headers.origin) || isAllowedMapsClientOrigin(req.headers.referer);

    if (hasVerifiedAuth || fromApp) return next();

    return res.status(403).json({
        success: false,
        message: 'Maps distance API is only available to authenticated app clients.',
    });
};
