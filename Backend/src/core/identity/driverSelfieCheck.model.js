import mongoose from 'mongoose';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const driverSelfieCheckSchema = new mongoose.Schema(
  {
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FoodDeliveryPartner',
      required: true,
      index: true,
    },
    identityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BuddyIdentity',
      default: null,
      index: true,
    },
    driverName: {
      type: String,
      trim: true,
      default: '',
    },
    driverPhone: {
      type: String,
      trim: true,
      default: '',
    },
    service: {
      type: String,
      enum: ['food', 'quickCommerce', 'taxi', 'all'],
      default: 'food',
      index: true,
    },
    imageUrl: {
      type: String,
      required: true,
      trim: true,
    },
    publicId: {
      type: String,
      trim: true,
      default: '',
    },
    completedCountAtUpload: {
      type: Number,
      default: 3,
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + TWENTY_FOUR_HOURS_MS),
    },
  },
  {
    collection: 'driver_selfie_checks',
    timestamps: true,
  },
);

driverSelfieCheckSchema.index({ createdAt: -1 });
// MongoDB automatically deletes documents once expiresAt is reached (24 hours after upload).
driverSelfieCheckSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const DriverSelfieCheck =
  mongoose.models.DriverSelfieCheck ||
  mongoose.model('DriverSelfieCheck', driverSelfieCheckSchema);
