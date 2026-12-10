/**
 * A restaurant enters its kitchen PREPARATION time (e.g. "15-20 mins"). Customers see a DELIVERY time,
 * which is the prep time plus a travel allowance. Both are stored: prepTime / prepTimeMinutes drive the
 * order's prep clock; estimatedDeliveryTime / estimatedDeliveryTimeMinutes stay what customer pages show.
 * shortcut: the travel allowance is a fixed 15 minutes, make it an admin setting if areas differ a lot.
 */
export const DELIVERY_TRAVEL_BUFFER_MINUTES = 15;

/** Fields to save for a prep-time text like "15-20 mins" or "20"; null when it holds no number. */
export const prepTimeFields = (value) => {
    const raw = String(value ?? '').trim();
    const nums = (raw.match(/\d+/g) || []).map(Number).filter((n) => Number.isFinite(n));
    if (!nums.length) return null;
    const lo = nums[0];
    const hi = nums[nums.length - 1];
    const b = DELIVERY_TRAVEL_BUFFER_MINUTES;
    return {
        prepTime: raw,
        prepTimeMinutes: hi,
        estimatedDeliveryTime: lo !== hi ? `${lo + b}-${hi + b} mins` : `${hi + b} mins`,
        estimatedDeliveryTimeMinutes: hi + b,
    };
};
