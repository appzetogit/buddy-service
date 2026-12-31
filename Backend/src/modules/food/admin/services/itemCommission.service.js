import mongoose from 'mongoose';
import { FoodRestaurantCommission } from '../models/restaurantCommission.model.js';
import { FoodItem } from '../models/food.model.js';
import { FoodAddon } from '../../restaurant/models/foodAddon.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { NotFoundError, ValidationError } from '../../../../core/auth/errors.js';

/**
 * Commission of single dishes and add-ons. It is kept on the restaurant's commission row, not on the dish:
 * dishes are public and the restaurant can edit them. Anything without its own rate uses the restaurant's.
 */
const NONE = { type: 'percentage', value: 0 };
const rate = (r) => ({ type: r?.type || NONE.type, value: Number(r?.value) || 0 });

/** Adds `commission: { type, value, own }` to each row ({ _id, restaurantId }) of an admin list. */
export async function withCommission(rows) {
    const rules = await FoodRestaurantCommission.find({ restaurantId: { $in: [...new Set(rows.map((r) => String(r.restaurantId)))].filter((id) => mongoose.isValidObjectId(id)) } }).lean();
    const byRestaurant = new Map(rules.map((r) => [String(r.restaurantId), {
        // A switched-off row means no commission at all for that restaurant.
        base: r.status === false ? NONE : rate(r.defaultCommission),
        own: new Map(r.status === false ? [] : (r.itemCommissions || []).map((i) => [String(i.itemId), rate(i)])),
    }]));
    return rows.map((row) => {
        const rule = byRestaurant.get(String(row.restaurantId));
        const own = rule?.own.get(String(row._id));
        return { ...row, commission: { ...(own || rule?.base || NONE), own: Boolean(own) } };
    });
}

/** Every dish and add-on of one restaurant with the commission it is charged. */
export async function getRestaurantItemCommissions(restaurantId) {
    if (!mongoose.isValidObjectId(String(restaurantId || ''))) throw new ValidationError('Invalid restaurantId');
    const [restaurant, rule, foods, addons] = await Promise.all([
        FoodRestaurant.findById(restaurantId).select('restaurantName').lean(),
        FoodRestaurantCommission.findOne({ restaurantId }).lean(),
        FoodItem.find({ restaurantId, approvalStatus: 'approved' }).select('name categoryName price variants restaurantId').sort({ categoryName: 1, name: 1 }).lean(),
        FoodAddon.find({ restaurantId, approvalStatus: 'approved', isDeleted: { $ne: true } }).select('draft published restaurantId').lean(),
    ]);
    if (!restaurant) throw new NotFoundError('Restaurant not found');
    const items = await withCommission([
        ...foods.map((f) => ({
            _id: f._id, restaurantId: f.restaurantId, kind: 'food', name: f.name, categoryName: f.categoryName || '',
            price: f.variants?.length ? Math.min(...f.variants.map((v) => Number(v.price) || 0)) : f.price,
        })),
        ...addons.map((a) => {
            const shown = a.published || a.draft || {};
            return { _id: a._id, restaurantId: a.restaurantId, kind: 'addon', name: shown.name || '', categoryName: 'Add-ons', price: shown.price || 0 };
        }),
    ]);
    return {
        restaurantId: String(restaurantId),
        restaurantName: restaurant.restaurantName || '',
        active: Boolean(rule) && rule.status !== false,
        defaultCommission: rule && rule.status !== false ? rate(rule.defaultCommission) : NONE,
        items,
    };
}

const readRate = (commission) => {
    if (commission === null) return null; // back to the restaurant's commission
    const type = commission?.type;
    const value = commission?.value === '' || commission?.value == null ? NaN : Number(commission.value);
    if (!['percentage', 'amount'].includes(type)) throw new ValidationError('Choose percentage or fixed amount');
    if (!Number.isFinite(value) || value < 0) throw new ValidationError('Commission value must be 0 or greater');
    if (type === 'percentage' && value > 100) throw new ValidationError('Percentage must be between 0-100');
    return { type, value };
};

/** Sets one rate on many dishes / add-ons (of any restaurants), or removes it with `commission: null`. */
export async function setItemCommissions({ itemIds, commission } = {}) {
    const newRate = readRate(commission);
    const ids = [...new Set((Array.isArray(itemIds) ? itemIds : []).map(String))].filter((id) => mongoose.isValidObjectId(id));
    if (!ids.length) throw new ValidationError('Select at least one item');
    if (ids.length > 5000) throw new ValidationError('Select at most 5000 items at a time');

    const [foods, addons] = await Promise.all([
        FoodItem.find({ _id: { $in: ids } }).select('restaurantId').lean(),
        FoodAddon.find({ _id: { $in: ids } }).select('restaurantId').lean(),
    ]);
    const byRestaurant = new Map();
    for (const { _id, restaurantId } of [...foods, ...addons]) {
        byRestaurant.set(String(restaurantId), [...(byRestaurant.get(String(restaurantId)) || []), _id]);
    }
    // Zone-restricted employees only find (and so only change) restaurants of their zones.
    const restaurants = await FoodRestaurant.find({ _id: { $in: [...byRestaurant.keys()] } }).select('_id').lean();

    let updated = 0;
    for (const { _id: restaurantId } of restaurants) {
        const own = byRestaurant.get(String(restaurantId));
        if (newRate) {
            // No restaurant commission yet: it stays 0 for the other dishes, as before.
            await FoodRestaurantCommission.updateOne(
                { restaurantId },
                { $setOnInsert: { restaurantId, defaultCommission: NONE, notes: '', status: true } },
                { upsert: true },
            );
        }
        // One update, so an order placed meanwhile never sees the old rate gone and the new one missing.
        await FoodRestaurantCommission.updateOne({ restaurantId }, [{
            $set: {
                itemCommissions: {
                    $concatArrays: [
                        { $filter: { input: { $ifNull: ['$itemCommissions', []] }, cond: { $not: [{ $in: ['$$this.itemId', own] }] } } },
                        newRate ? own.map((itemId) => ({ itemId, ...newRate })) : [],
                    ],
                },
            },
        }]);
        updated += own.length;
    }
    if (!updated) throw new NotFoundError('Items not found');
    return { updated };
}
