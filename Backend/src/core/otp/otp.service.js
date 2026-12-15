import crypto from 'crypto';
import ms from 'ms';
import { FoodOtp } from './otp.model.js';
import { config } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { ValidationError } from '../auth/errors.js';
import { sendWhatsappOtp } from '../../utils/whatsapp.js';

const generateOtpCode = () => {
    const code = crypto.randomInt(1000, 9999);
    return String(code);
};

/**
 * Fixed OTP for listed numbers, from DEMO_LOGIN_PHONES=9301988718:1234,... (same setting the taxi
 * login reads). Only an addition: unlisted numbers, or a malformed entry, get a real OTP as before.
 */
const demoOtpFor = (phone, role) => {
    const last10 = (v) => String(v || '').replace(/\D/g, '').slice(-10);
    // DRIVER_FIXED_OTP_PHONES=9999999999:1234 -> same idea, but only for the driver login; users/restaurants/sellers on that number keep real OTPs.
    const driver = String(role || '').trim().toLowerCase() === 'driver' ? ',' + (process.env.DRIVER_FIXED_OTP_PHONES || '') : '';
    for (const entry of (String(process.env.DEMO_LOGIN_PHONES || '') + driver).split(',')) {
        const [p, code] = entry.split(':');
        if (last10(p).length === 10 && last10(p) === last10(phone) && /^\d{4,8}$/.test(String(code || '').trim())) {
            return String(code).trim();
        }
    }
    return null;
};

/**
 * FIXED_OTP_ROLES=seller,restaurant -> those roles always get OTP 1234 and nothing is sent. Users and
 * drivers keep the WhatsApp OTP. Empty (the default) = off.
 */
const FIXED_OTP = '1234';
const fixedRoleFor = (role) => {
    const r = String(role || '').trim().toLowerCase();
    return r && String(process.env.FIXED_OTP_ROLES || '').toLowerCase().split(',').map((v) => v.trim()).includes(r) ? r : null;
};

export { demoOtpFor };

export const createOrUpdateOtp = async (phone, { role } = {}) => {
    const fixedRole = fixedRoleFor(role);
    const existing = await FoodOtp.findOne({ phone });
    const now = new Date();

    // Rate Limiting Logic
    if (existing) {
        const windowMs = (config.otpRateWindow || 600) * 1000;
        const isInWindow = now - existing.lastRequestAt < windowMs;

        if (isInWindow) {
            if (existing.requestCount >= (config.otpRateLimit || 3)) {
                logger.warn(`Rate limit exceeded for phone ${phone}`);
                throw new ValidationError(`Too many OTP requests. Please try again after ${Math.ceil(windowMs / 60000)} minutes.`);
            }
            existing.requestCount += 1;
        } else {
            // Reset count if window has passed
            existing.requestCount = 1;
        }
    }

    const demoOtp = demoOtpFor(phone, role);
    // A resend while the last code is still valid sends the SAME code again. WhatsApp delivery is
    // sometimes slow; with a fresh code each time, the late message held an already-replaced OTP.
    const reusable =
        existing &&
        existing.otp &&
        existing.expiresAt > new Date(now.getTime() + 60 * 1000) &&
        existing.attempts < (config.otpMaxAttempts || 5) &&
        (existing.fixed || null) === fixedRole; // never carry a fixed code over to another role
    let otp;
    if (fixedRole) {
        otp = FIXED_OTP;
    } else if (demoOtp) {
        otp = demoOtp;
    } else if (reusable) {
        otp = existing.otp;
    } else if (config.useDefaultOtp) {
        otp = '1234';
        logger.info(`Default OTP mode enabled – OTP is ${otp} for phone ${phone}`);
    } else {
        otp = generateOtpCode();
    }

    // Expiry calculation: prioritize seconds, then minutes, then fallback to MS string
    let ttlMs;
    if (config.otpExpirySeconds) {
        ttlMs = config.otpExpirySeconds * 1000;
    } else if (config.otpExpiryMinutes) {
        ttlMs = config.otpExpiryMinutes * 60 * 1000;
    } else {
        ttlMs = ms(config.otpExpiry || '5m');
    }
    const expiresAt = new Date(now.getTime() + ttlMs);

    if (existing) {
        existing.otp = otp;
        existing.fixed = fixedRole;
        existing.expiresAt = expiresAt;
        if (!reusable) existing.attempts = 0; // a re-sent code keeps its wrong-attempt count
        existing.lastRequestAt = now;
        await existing.save();
    } else {
        await FoodOtp.create({
            phone,
            otp,
            fixed: fixedRole,
            expiresAt,
            requestCount: 1,
            lastRequestAt: now
        });
    }

    // USE_DEFAULT_OTP=true -> fixed 1234, nothing sent. Otherwise the OTP goes out on WhatsApp.
    // Failure is logged, not thrown: the OTP is already stored and the user can resend.
    // Sent in the background: the provider can take 10-20 s, and the app should show "OTP sent" at once.
    if (!config.useDefaultOtp && !demoOtp && !fixedRole) {
        void sendWhatsappOtp(phone, otp).catch(() => {});
    }

    return otp;
};

export const verifyOtp = async (phone, otp, { consume = true, role } = {}) => {
    const record = await FoodOtp.findOne({ phone });
    // A fixed code opens only the role it was issued for, never another login on the same phone.
    if (record?.fixed && record.fixed !== String(role || '').trim().toLowerCase()) {
        return { valid: false, reason: 'Invalid OTP' };
    }
    if (!record) {
        return { valid: false, reason: 'OTP not found' };
    }

    if (record.expiresAt < new Date()) {
        return { valid: false, reason: 'OTP expired' };
    }

    if (record.attempts >= config.otpMaxAttempts) {
        return { valid: false, reason: 'Max attempts exceeded' };
    }

    record.attempts += 1;

    if (record.otp !== otp) {
        await record.save();
        return { valid: false, reason: 'Invalid OTP' };
    }

    if (consume) {
        await record.deleteOne();
    }

    return { valid: true, record };
};

export const consumeOtp = async (phone) => {
    await FoodOtp.deleteOne({ phone });
};

