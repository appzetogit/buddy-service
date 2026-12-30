import mongoose from 'mongoose';

const earningAddonSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true, index: true },
        description: { type: String, trim: true, default: '' },
        requiredOrders: { type: Number, required: true, min: 1 },
        earningAmount: { type: Number, required: true, min: 0 },
        startDate: { type: Date, required: true, index: true },
        endDate: { type: Date, required: true, index: true },
        /** How often the count starts again: every day, every week, or never (one bonus for the whole offer). */
        period: { type: String, enum: ['daily', 'weekly', 'once'], default: 'daily' },
        /** Which deliveries count. */
        services: { type: [{ type: String, enum: ['food', 'quickCommerce', 'taxi'] }], default: ['food', 'quickCommerce', 'taxi'] },
        /** true: paid on top of other offers; false: a step of the ladder of offers with the same period and services. */
        stackable: { type: Boolean, default: false },
        /** Bonuses given so far, all riders. */
        currentRedemptions: { type: Number, default: 0 },
        status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true }
    },
    { collection: 'food_earning_addons', timestamps: true }
);

earningAddonSchema.index({ status: 1, startDate: 1, endDate: 1 });

export const FoodEarningAddon = mongoose.model('FoodEarningAddon', earningAddonSchema);

