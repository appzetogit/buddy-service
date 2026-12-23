import mongoose from 'mongoose';

const deliveryFeeRangeSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    min: { type: Number, required: true, min: 0 },
    max: { type: Number, required: true, min: 0 },
    fee: { type: Number, required: true, min: 0 },
    deliveryBoyPerKm: { type: Number, min: 0, default: 0 },
    deliveryBoyBasePay: { type: Number, min: 0, default: 0 },
    status: { type: Boolean, default: true },
  },
  { _id: false },
);

const quickFeeSettingsSchema = new mongoose.Schema(
  {
    deliveryFee: { type: Number, min: 0 },
    deliveryFeeRanges: { type: [deliveryFeeRangeSchema], default: [] },
    freeDeliveryThreshold: { type: Number, min: 0, default: 0 },
    platformFee: { type: Number, min: 0, default: 0 },
    // GST added on top of each platform charge (0 = none). Product GST comes from Header Categories.
    deliveryGstRate: { type: Number, min: 0, max: 100, default: 0 },
    platformFeeGstRate: { type: Number, min: 0, max: 100, default: 0 },
    packagingGstRate: { type: Number, min: 0, max: 100, default: 0 },
    handlingFeeGstRate: { type: Number, min: 0, max: 100, default: 0 },

    returnDeliveryCommission: { type: Number, min: 0, default: 0 },
    returnPickupFee: { type: Number, min: 0, default: 0 },
    /** @deprecated Customer returns now live on header categories. Kept for old documents. */
    returnWindowHours: { type: Number, min: 1, default: 72 },
    /** @deprecated Customer returns now live on header categories. Kept for old documents. */
    returnsEnabled: { type: Boolean, default: true },
    /** Seller withdrawal request amount limits (₹). 0 max = no upper cap. */
    minWithdrawalAmount: { type: Number, min: 0, default: 0 },
    maxWithdrawalAmount: { type: Number, min: 0, default: 0 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { collection: 'quick_fee_settings', timestamps: true },
);

quickFeeSettingsSchema.index({ isActive: 1, createdAt: -1 });

export const QuickFeeSettings = mongoose.model(
  'QuickFeeSettings',
  quickFeeSettingsSchema,
  'quick_fee_settings',
);
