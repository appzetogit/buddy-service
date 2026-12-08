import { ValidationError } from '../../../core/auth/errors.js';

/**
 * Daily window in which a dish is shown and can be ordered (India time).
 * Stored as 24h "HH:mm" in availableFrom / availableTo; empty = all day. From > To runs past midnight.
 */
const istClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const istTime = (date = new Date()) => istClock.format(date);

/** Accepts "18:30" or "6:30 PM"; returns "18:30". */
export const parseClock = (value) => {
    const match = String(value ?? '').trim().match(/^(\d{1,2}):([0-5]\d)\s*([ap]\.?m\.?)?$/i);
    if (!match) return null;
    let hour = Number(match[1]);
    if (match[3]) {
        if (hour < 1 || hour > 12) return null;
        hour = (hour % 12) + (/^p/i.test(match[3]) ? 12 : 0);
    } else if (hour > 23) return null;
    return `${String(hour).padStart(2, '0')}:${match[2]}`;
};

/** Slot fields of a create/update body; {} when neither was sent. */
export const timeSlotFromBody = (body = {}) => {
    const { availableFrom, availableTo } = body;
    if (availableFrom === undefined && availableTo === undefined) return {};
    const blank = (v) => v === null || v === undefined || String(v).trim() === '';
    if (blank(availableFrom) && blank(availableTo)) return { availableFrom: '', availableTo: '' };
    const from = parseClock(availableFrom);
    const to = parseClock(availableTo);
    if (!from || !to) throw new ValidationError('Set both the start and end time, like 6:00 AM and 10:00 AM');
    if (from === to) throw new ValidationError('Start and end time cannot be the same');
    return { availableFrom: from, availableTo: to };
};

export const isInTimeSlot = (food, date = new Date()) => {
    const { availableFrom: from, availableTo: to } = food || {};
    if (!from || !to) return true;
    const now = istTime(date);
    return from < to ? now >= from && now < to : now >= from || now < to;
};

/** Mongo condition for the same rule; add it to a query's `$and`. */
export const timeSlotFilter = (date = new Date()) => {
    const now = istTime(date);
    const started = { $lte: ['$availableFrom', now] };
    const notEnded = { $gt: ['$availableTo', now] };
    return {
        $or: [
            { availableFrom: { $in: [null, ''] } },
            { $expr: { $cond: [{ $lt: ['$availableFrom', '$availableTo'] }, { $and: [started, notEnded] }, { $or: [started, notEnded] }] } },
        ],
    };
};

export const to12h = (clock) => {
    const [hour, minute] = String(clock).split(':').map(Number);
    return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
};

export const timeSlotLabel = (food) => (food?.availableFrom && food?.availableTo
    ? `${to12h(food.availableFrom)} - ${to12h(food.availableTo)}`
    : '');
