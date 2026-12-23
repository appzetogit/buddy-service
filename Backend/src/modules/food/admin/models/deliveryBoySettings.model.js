import mongoose from 'mongoose';

const salarySlabSchema = new mongoose.Schema(
    {
        orderCount: { type: Number, required: true, min: 0 },
        salaryAmount: { type: Number, required: true, min: 0 }
    },
    { _id: false }
);

const deliverySpeedOptionSchema = new mongoose.Schema(
    {
        id: { type: String, required: true, trim: true },
        name: { type: String, required: true, trim: true },
        badge: { type: String, default: '', trim: true },
        badgeColor: { type: String, default: 'bg-slate-100 text-slate-700 border border-slate-200' },
        time: { type: String, default: '', trim: true },
        estimatedTime: { type: Number, default: 30, min: 1 },
        // "auto apply by distance": this option is for deliveries up to this many km; 0 = no limit
        maxDistanceKm: { type: Number, default: 0, min: 0 },
        feeModifier: { type: Number, default: 0 },
        /**
         * Of a positive feeModifier, how much goes to the driver (₹).
         * Admin gets the remainder. Ignored when feeModifier <= 0 (admin bears).
         */
        driverShareAmount: { type: Number, default: 0, min: 0 },
        /** Short line shown directly on the option card/list, e.g. "normal delivery". */
        description: { type: String, default: '', trim: true },
        /**
         * Heading for the "what is this?" info popup a customer opens by tapping an info icon
         * on the option, e.g. "What is Priority Delivery?". Shown with `description` as the
         * popup body. Empty = no info icon shown for that option.
         */
        detailTitle: { type: String, default: '', trim: true },
        /** Illustration shown at the top of the info popup (Cloudinary URL). Optional. */
        image: { type: String, default: '', trim: true },
        icon: { type: String, enum: ['bike', 'leaf', 'zap', 'truck', 'clock'], default: 'bike' },
        /** Ties the option to a Delivery Pricing mode (price add-on + ETA offset). '' = option keeps its own fee/ETA. */
        speedMode: { type: String, enum: ['', 'standard', 'priority', 'saver'], default: '' },
        isEnabled: { type: Boolean, default: true },
        isDefault: { type: Boolean, default: false },
        sortOrder: { type: Number, default: 0, min: 0 },
    },
    { _id: false }
);

const deliveryBoySettingsSchema = new mongoose.Schema(
    {
        adminCommissionPercentage: { type: Number, default: 0, min: 0, max: 100 },
        weeklySalarySlabs: { type: [salarySlabSchema], default: [] },
        monthlySalarySlabs: { type: [salarySlabSchema], default: [] },
        // Multi-Restaurant Order Settings
        multiOrderEnabled: { type: Boolean, default: true },
        multiOrderMaxDistance: { type: Number, default: 5, min: 2, max: 5 }, // max road km between R1 and R2 (2–5)
        multiOrderAdditionalCharge: { type: Number, default: 0, min: 0 }, // extra fee for 2nd pickup
        /**
         * How many accepted orders one rider may hold at once (order stacking).
         * 2 = accept a second order while the first is still running, deliver both, and only
         * then become eligible for a third. 1 restores the old one-trip-at-a-time behaviour.
         */
        maxConcurrentOrders: { type: Number, default: 2, min: 1, max: 5 },
        // Order Sharing Settings
        splitOrderEnabled: { type: Boolean, default: true },
        splitOrderThreshold: { type: Number, default: 20, min: 1 },
        deliverySpeedOptions: { type: [deliverySpeedOptionSchema], default: [] },
        autoSpeedByDistance: { type: Boolean, default: false },
        // Distance-slab delivery pricing + dynamic ETA (see utils/deliverySlabPricing.js); off until the admin enables it
        deliveryPricing: { type: mongoose.Schema.Types.Mixed, default: undefined },
        isActive: { type: Boolean, default: true }
    },
    { collection: 'food_delivery_boy_settings', timestamps: true }
);

export const FoodDeliveryBoySettings = mongoose.model('FoodDeliveryBoySettings', deliveryBoySettingsSchema);
