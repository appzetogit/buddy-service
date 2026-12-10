import { ValidationError } from '../../../core/auth/errors.js';

/**
 * Daily window in which a dish is shown and can be ordered (India time).
 * Stored as 24h "HH:mm" in availableFrom / availableTo; empty = all day. From > To runs past midnight.
 */
const istClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const istTime = (date = new Date()) => istClock.format(date);

// IST calendar parts: weekday 0=Sunday..6, month 1..12.
const istDate = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short', month: 'numeric' });
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const istDayMonth = (date = new Date()) => {
    const parts = Object.fromEntries(istDate.formatToParts(date).map((p) => [p.type, p.value]));
    return { day: WEEKDAYS.indexOf(parts.weekday), month: Number(parts.month) };
};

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
const intList = (value, min, max, label) => {
    if (value === undefined) return undefined;
    const list = Array.isArray(value) ? value : [];
    const nums = [...new Set(list.map(Number))];
    if (nums.some((n) => !Number.isInteger(n) || n < min || n > max)) throw new ValidationError(`Invalid ${label}`);
    return nums.sort((a, b) => a - b);
};

export const timeSlotFromBody = (body = {}) => {
    const { availableFrom, availableTo } = body;
    const out = {};
    const days = intList(body.availableDays, 0, 6, 'days');
    const months = intList(body.availableMonths, 1, 12, 'months');
    if (days !== undefined) out.availableDays = days.length === 7 ? [] : days;
    if (months !== undefined) out.availableMonths = months.length === 12 ? [] : months;
    if (availableFrom === undefined && availableTo === undefined) return out;
    const blank = (v) => v === null || v === undefined || String(v).trim() === '';
    if (blank(availableFrom) && blank(availableTo)) return { ...out, availableFrom: '', availableTo: '' };
    const from = parseClock(availableFrom);
    const to = parseClock(availableTo);
    if (!from || !to) throw new ValidationError('Set both the start and end time, like 6:00 AM and 10:00 AM');
    if (from === to) throw new ValidationError('Start and end time cannot be the same');
    return { ...out, availableFrom: from, availableTo: to };
};

/** True when the dish can be ordered at `date`: right month, right weekday and inside the daily window. */
export const isInTimeSlot = (food, date = new Date()) => {
    const { availableFrom: from, availableTo: to, availableDays: days, availableMonths: months } = food || {};
    const { day, month } = istDayMonth(date);
    if (months?.length && !months.includes(month)) return false;
    const hasWindow = Boolean(from && to);
    const now = istTime(date);
    // After midnight, a window that started yesterday still belongs to yesterday's weekday.
    const afterMidnightPart = hasWindow && from > to && now < to;
    const slotDay = afterMidnightPart ? (day + 6) % 7 : day;
    if (days?.length && !days.includes(slotDay)) return false;
    if (!hasWindow) return true;
    return from < to ? now >= from && now < to : now >= from || now < to;
};

/** Mongo condition for the same rule; add it to a query's `$and`. */
// Dishes are now always listed (customers can schedule them); the ordering rule is enforced by
// isInTimeSlot at checkout. The old hide-outside-window filter is kept below, unused.
export const timeSlotFilter = () => ({});

export const timeSlotFilterHidingOutsideWindow = (date = new Date()) => {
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "8:00 AM to 10:00 AM, Mon, Tue, Jan, Feb" for messages; '' when the dish has no restriction. */
export const slotDescription = (food) => [
    timeSlotLabel(food).replace(' - ', ' to '),
    food?.availableDays?.length ? food.availableDays.map((d) => WEEKDAYS[d]).join(', ') : '',
    food?.availableMonths?.length ? food.availableMonths.map((m) => MONTHS[m - 1]).join(', ') : '',
].filter(Boolean).join(' | ');
