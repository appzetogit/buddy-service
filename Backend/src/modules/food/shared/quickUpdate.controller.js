import mongoose from 'mongoose';
import { FoodItem } from '../admin/models/food.model.js';
import { sendResponse, sendError } from '../../../utils/response.js';

const MAX_ITEMS = 500;

/**
 * Menu Manager: change price and on/off for many items in one call.
 * Items with variants keep their prices (edit those from the item form).
 * Body: { restaurantId, items: [{ id, price?, isAvailable? }] } - only the given fields change.
 */
export async function quickUpdateFoods(req, res, next) {
    try {
        const { restaurantId, items } = req.body || {};
        if (!mongoose.Types.ObjectId.isValid(restaurantId)) return sendError(res, 400, 'restaurantId is required');
        if (!Array.isArray(items) || !items.length) return sendError(res, 400, 'No items to update');
        if (items.length > MAX_ITEMS) return sendError(res, 400, `Maximum ${MAX_ITEMS} items per request`);

        let updated = 0;
        const failed = [];
        for (const it of items) {
            const id = String(it?.id || '');
            try {
                if (!mongoose.Types.ObjectId.isValid(id)) throw new Error('Invalid item id');
                const set = {};
                if (it.price !== undefined) {
                    const price = Number(it.price);
                    if (!Number.isFinite(price) || price <= 0) throw new Error('Price must be a number above 0');
                    set.price = price;
                }
                if (it.isAvailable !== undefined) set.isAvailable = it.isAvailable !== false;
                if (!Object.keys(set).length) throw new Error('Nothing to change');
                // Variant items have no single price, so a price change is refused for them.
                const filter = { _id: id, restaurantId, ...(set.price !== undefined ? { 'variants.0': { $exists: false } } : {}) };
                const r = await FoodItem.updateOne(filter, { $set: set });
                if (!r.matchedCount) throw new Error(set.price !== undefined ? 'Item not found, or it has variants (edit its price in the item form)' : 'Item not found');
                updated += 1;
            } catch (err) {
                failed.push({ id, reason: err.message });
            }
        }
        return sendResponse(res, 200, 'Menu updated', { updated, failed });
    } catch (error) {
        next(error);
    }
}
