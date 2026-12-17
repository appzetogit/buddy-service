/**
 * KOT (Kitchen Order Ticket): what the kitchen must cook, on 58mm or 80mm thermal paper.
 * One formatter for the web panel and the Flutter app, so both print the same slip.
 * Carries the customer's name and the rider's pickup OTP; no prices, phone numbers or addresses. No I/O here.
 */

/** Characters per line: fewer than the printer's normal 32/48, so the kitchen gets a bigger font. */
export const KOT_COLUMNS = { 58: 24, 80: 36 };

export const kotWidth = (value) => (Number(value) === 58 ? 58 : 80);

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** Word wrap; a word longer than the line is split. Continuation lines get `indent`. */
export function wrap(text, columns, indent = '') {
    const out = [];
    let line = '';
    const room = () => columns - (out.length ? indent.length : 0);
    const push = () => {
        out.push((out.length ? indent : '') + line);
        line = '';
    };
    for (let word of clean(text).split(' ').filter(Boolean)) {
        if (line && line.length + 1 + word.length > room()) push();
        while (word.length > room()) {
            line = word.slice(0, room());
            word = word.slice(line.length);
            push();
        }
        if (word) line = line ? `${line} ${word}` : word;
    }
    if (line) push();
    return out;
}

const part = (date, options) =>
    new Date(date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...options }).replace(/\u202f/g, ' ');
const when = (date) =>
    `${part(date, { day: '2-digit', month: 'short', year: 'numeric' })} at ${part(date, { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase()}`;

/** A multi-restaurant order: each kitchen only gets its own dishes. */
export function itemsFor(order, restaurantId) {
    const items = Array.isArray(order?.items) ? order.items : [];
    const mine = String(restaurantId || '');
    const primary = String(order?.restaurantId?._id || order?.restaurantId || '');
    return items.filter((item) => String(item.restaurantId || primary) === mine);
}

/** How many times this kitchen already printed the ticket. */
export const printsBy = (order, restaurantId) =>
    (order?.kotPrints || []).filter((p) => String(p.restaurantId) === String(restaurantId)).length;

export function buildKot(order, restaurantId, width = 80, now = new Date(), earlierPrints = printsBy(order, restaurantId)) {
    const paper = kotWidth(width);
    const columns = KOT_COLUMNS[paper];
    const lines = [];
    const add = (text, style = 'normal') => lines.push({ text, style });
    const addWrapped = (text, style, indent) => wrap(text, columns, indent).forEach((l) => add(l, style));
    const center = (text, style) =>
        wrap(text, columns).forEach((l) => add(' '.repeat(Math.max(0, Math.floor((columns - l.length) / 2))) + l, style));
    const rule = (mark = '-') => add(mark.repeat(columns));
    const gap = () => add('');

    const mine = String(restaurantId || '');
    const pickup = (order.pickups || []).find((p) => String(p.restaurantId || '') === mine);
    const orderId = clean(order.order_id || order.orderId || order._id);
    const status = clean(order.orderStatus || order.status).toLowerCase();
    const cancelled = status.includes('cancel') || status.includes('reject');
    const selfPickup = order.fulfillment === 'pickup';

    // SooperBuddy KOT format: centred header, left aligned items, rider's pickup OTP at the end.
    center('SOOPERBUDDY ORDER', 'bold');
    rule('=');
    center(`Order ID: SB${orderId.replace(/^FOD-/i, '')}`, 'bold');
    center(when(order.createdAt || now));
    if (cancelled) center('*** CANCELLED - DO NOT COOK ***', 'bold');
    if (earlierPrints > 0) center(`*** REPRINT ${earlierPrints} ***`, 'bold');
    if (order.scheduledAt) addWrapped(`SCHEDULED FOR: ${when(order.scheduledAt)}`, 'bold');
    gap();
    const customer = clean(order.customerName);
    if (customer) {
        addWrapped(`Name: ${customer}`, 'bold');
        gap();
    }

    const items = itemsFor(order, restaurantId);
    const count = items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
    add(`Total Items: ${count}`, 'bold');
    rule();
    for (const item of items) {
        const prefix = `${Number(item.quantity) || 1} x `;
        const variant = clean(item.variantName);
        addWrapped(`${prefix}${clean(item.name)}${variant ? ` (${variant})` : ''}`, 'bold', ' '.repeat(prefix.length));
        // wrap() trims leading spaces, so the note's indent is added after wrapping.
        if (clean(item.notes)) wrap(`* ${clean(item.notes)}`, columns - 2, '  ').forEach((l) => add(`  ${l}`));
    }
    rule();
    const notes = [...new Set([order.restaurantNote, order.note].map(clean).filter(Boolean))];
    if (notes.length) addWrapped(`Notes: ${notes.join(' | ')}`, 'bold');
    addWrapped(`Cutlery: ${order.sendCutlery === false ? 'NO' : 'YES'}`);
    rule();

    // A self-pickup customer holds the code; the kitchen must never see it.
    const otp = selfPickup || cancelled ? '' : clean(order.pickupOtp || pickup?.pickupOtp);
    if (selfPickup) {
        gap();
        center('SELF PICKUP', 'bold');
        center('Ask customer for the code');
    } else if (otp) {
        gap();
        center(`PICKUP OTP: ${otp}`, 'bold');
        gap();
        center('Share OTP with Rider');
        center('to verify pickup');
    }

    return { orderId, width: paper, columns, itemCount: count, reprint: earlierPrints > 0, lines, text: lines.map((l) => l.text).join('\n') };
}
