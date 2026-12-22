import jwt from 'jsonwebtoken';
import { config } from '../../config/env.js';

export const signAccessToken = (payload) => {
    return jwt.sign(payload, config.jwtAccessSecret, {
        // Admin sessions are short; the panel renews them silently with the refresh token.
        expiresIn: payload?.role === 'ADMIN' ? (process.env.ADMIN_ACCESS_EXPIRES || '12h') : config.jwtAccessExpiresIn
    });
};

export const signRefreshToken = (payload) => {
    return jwt.sign(payload, config.jwtRefreshSecret, {
        expiresIn: config.jwtRefreshExpiresIn
    });
};

export const verifyAccessToken = (token) => {
    return jwt.verify(token, config.jwtAccessSecret, { algorithms: ['HS256'] });
};

export const verifyRefreshToken = (token) => {
    return jwt.verify(token, config.jwtRefreshSecret, { algorithms: ['HS256'] });
};

const SELLER_REGISTRATION_PURPOSE = 'seller_onboarding';

/** Short-lived token for a Quick Commerce seller mid-registration (before an account exists). */
export const verifySellerRegistrationToken = (token) => {
    const decoded = jwt.verify(token, config.jwtAccessSecret, { algorithms: ['HS256'] });
    if (decoded?.purpose !== SELLER_REGISTRATION_PURPOSE) {
        const err = new Error('Invalid seller registration token');
        err.name = 'JsonWebTokenError';
        throw err;
    }
    return decoded;
};

export const signSellerRegistrationToken = (phone) => {
    const digits = String(phone || '').replace(/\D/g, '');
    return jwt.sign(
        {
            purpose: SELLER_REGISTRATION_PURPOSE,
            phone: digits,
            phoneLast10: digits.slice(-10),
            role: 'SELLER',
        },
        config.jwtAccessSecret,
        { expiresIn: '2h' },
    );
};

