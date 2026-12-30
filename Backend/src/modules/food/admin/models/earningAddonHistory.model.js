import mongoose from 'mongoose';

const earningAddonHistorySchema = new mongoose.Schema(
    {
        offerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodEarningAddon', required: true, index: true },
        deliveryPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', required: true, index: true },

        offerTitle: { type: String, trim: true, default: '' },
        /** The day / week it was earned in, e.g. 'day:2027-01-05'. */
        periodKey: { type: String, default: undefined },

        ordersCompleted: { type: Number, default: 0 },
        ordersRequired: { type: Number, default: 0 },

        earningAmount: { type: Number, default: 0 },
        totalEarning: { type: Number, default: 0 },

        status: { type: String, enum: ['pending', 'credited', 'failed', 'cancelled'], default: 'pending', index: true },
        completedAt: { type: Date, default: Date.now, index: true },

        creditedAt: { type: Date },
        creditedNotes: { type: String, trim: true, default: '' },

        cancelledAt: { type: Date },
        cancelReason: { type: String, trim: true, default: '' }
    },
    { collection: 'food_earning_addon_history', timestamps: true }
);

earningAddonHistorySchema.index({ deliveryPartnerId: 1, completedAt: -1 });
earningAddonHistorySchema.index({ offerId: 1, deliveryPartnerId: 1, status: 1 });

// One bonus per offer, rider and period, whoever tries to give it.
earningAddonHistorySchema.index(
    { offerId: 1, deliveryPartnerId: 1, periodKey: 1 },
    { unique: true, partialFilterExpression: { periodKey: { $type: 'string' } } },
);

export const FoodEarningAddonHistory = mongoose.model('FoodEarningAddonHistory', earningAddonHistorySchema);

