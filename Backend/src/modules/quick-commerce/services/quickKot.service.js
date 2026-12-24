/**
 * Seller KOT for Quick Commerce: the same slip layout as the restaurant KOT (58mm / 80mm thermal),
 * but with this seller's QC items only. Reuses the Food formatter helpers; no I/O here.
 */
import { KOT_COLUMNS, kotWidth, wrap } from '../../food/orders/services/kot.service.js';

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const part = (date, options) =>
    new Date(date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...options }).replace(/\u202f/g, ' ');
const when = (date) =>
    `${part(date, { day: '2-digit', month: 'short', year: 'numeric' })} at ${part(date, { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase()}`;

/** Only this seller's quick items (an order can hold other sellers' items or Food items). */
export const sellerItemsFor = (order, sellerId) =>
    (Array.isArray(order?.items) ? order.items : []).filter(
        (i) => i?.type === 'quick' && String(i?.sourceId || '').trim() === String(sellerId || ''),
    );

/** The pickup OTP this seller hands to the rider: own stop OTP on multi-store orders, else the order's. */
export const sellerPickupOtp = (order, sellerId) => {
    const stop = (order?.pickups || []).find((p) => String(p.restaurantId || p.sellerId || '') === String(sellerId));
    return clean(stop ? stop.pickupOtp : order?.pickupOtp);
};

export const printsBy = (order, sellerId) =>
    (order?.kotPrints || []).filter((p) => String(p.sellerId) === String(sellerId)).length;

export function buildQuickKot(order, sellerId, width = 80, now = new Date(), earlierPrints = printsBy(order, sellerId)) {
    const paper = kotWidth(width);
    const columns = KOT_COLUMNS[paper];
    const lines = [];
    const add = (text, style = 'normal') => lines.push({ text, style });
    const addWrapped = (text, style, indent) => wrap(text, columns, indent).forEach((l) => add(l, style));
    const center = (text, style) =>
        wrap(text, columns).forEach((l) => add(' '.repeat(Math.max(0, Math.floor((columns - l.length) / 2))) + l, style));
    const rule = (mark = '-') => add(mark.repeat(columns));
    const gap = () => add('');

    const orderId = clean(order.orderId || order._id);
    const status = clean(order.orderStatus).toLowerCase();
    const cancelled = status.includes('cancel') || status.includes('reject');

    center('SOOPERBUDDY', 'bold');
    if (clean(order.shopName)) center(clean(order.shopName), 'bold');
    center('MARKETPLACE ORDER');
    rule('=');
    center(`Order ID: ${orderId}`, 'bold');
    center(when(order.createdAt || now));
    if (cancelled) center('*** CANCELLED - DO NOT PACK ***', 'bold');
    if (earlierPrints > 0) center(`*** REPRINT ${earlierPrints} ***`, 'bold');
    if (order.scheduledAt) addWrapped(`SCHEDULED FOR: ${when(order.scheduledAt)}`, 'bold');
    gap();
    const customer = clean(order.customerName);
    if (customer) {
        addWrapped(`Name: ${customer}`, 'bold');
        gap();
    }

    const items = sellerItemsFor(order, sellerId);
    const count = items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
    add(`Total Items: ${count}`, 'bold');
    rule();
    for (const item of items) {
        const prefix = `${Number(item.quantity) || 1} x `;
        const variant = clean(item.variantName);
        addWrapped(`${prefix}${clean(item.name)}${variant ? ` (${variant})` : ''}`, 'bold', ' '.repeat(prefix.length));
        if (clean(item.notes)) wrap(`* ${clean(item.notes)}`, columns - 2, '  ').forEach((l) => add(`  ${l}`));
    }
    rule();
    if (clean(order.note)) addWrapped(`Notes: ${clean(order.note)}`, 'bold');
    if (clean(order.note)) rule();

    const otp = cancelled ? '' : sellerPickupOtp(order, sellerId);
    if (otp) {
        gap();
        center(`PICKUP OTP: ${otp}`, 'bold');
        gap();
        center('Share OTP with Rider');
        center('to verify pickup');
    }
    gap();
    rule();
    center('Thank you for choosing', 'bold');
    center('SooperBuddy', 'bold');

    return { orderId, width: paper, columns, itemCount: count, reprint: earlierPrints > 0, lines, text: lines.map((l) => l.text).join('\n') };
}
