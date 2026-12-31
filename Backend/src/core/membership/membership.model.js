import mongoose from 'mongoose';
import { SERVICES, TIERS } from './membership.catalog.js';

const amount = { type: Number, default: 0, min: 0 };
const serviceBenefit = {
  enabled: { type: Boolean, default: false }, charges: [String], maxOrders: { type: Number, default: 0 },
  // see normalizeBenefits in membership.catalog.js
  freeKm: amount, perKm: amount, discountPercent: amount, discountMax: amount,
  _id: false,
};
const benefitsShape = Object.fromEntries(SERVICES.map((s) => [s, serviceBenefit]));

const planSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    tier: { type: String, enum: TIERS, default: 'basic' },
    description: { type: String, default: '', trim: true },
    price: { type: Number, required: true, min: 1 },
    durationValue: { type: Number, required: true, min: 1 },
    durationUnit: { type: String, enum: ['day', 'week', 'month'], required: true },
    durationDays: { type: Number, required: true, min: 1 },
    benefits: benefitsShape,
    // 'all' = every customer; 'selected' = only allowedUserIds; 'zones' = customers living in the chosen zones
    audience: { type: String, enum: ['all', 'selected', 'zones'], default: 'all' },
    allowedUserIds: [{ type: mongoose.Schema.Types.ObjectId }],
    zones: {
      food: [{ type: mongoose.Schema.Types.ObjectId }],
      quick: [{ type: mongoose.Schema.Types.ObjectId }],
      taxi: [{ type: mongoose.Schema.Types.ObjectId }],
      _id: false,
    },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'membership_plans' },
);

const usageCounters = Object.fromEntries(SERVICES.map((s) => [s, { type: Number, default: 0 }]));

const membershipSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    planId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    // Copy of the plan at purchase time: later admin edits never change what the customer bought.
    plan: {
      name: String,
      tier: String,
      price: Number,
      durationDays: Number,
      benefits: benefitsShape,
      _id: false,
    },
    status: { type: String, enum: ['pending_payment', 'active', 'expired', 'cancelled'], default: 'pending_payment', index: true },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null, index: true },
    payment: {
      amount: { type: Number, default: 0 },
      razorpayOrderId: { type: String, default: '', index: true },
      razorpayPaymentId: { type: String, default: '' },
      paidAt: { type: Date, default: null },
      _id: false,
    },
    usage: { type: new mongoose.Schema(usageCounters, { _id: false }), default: () => ({}) },
    // Charges the platform absorbed for this customer, per service (Rs).
    savings: { type: new mongoose.Schema(usageCounters, { _id: false }), default: () => ({}) },
  },
  { timestamps: true, collection: 'user_memberships' },
);

const usageSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    membershipId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    service: { type: String, enum: SERVICES, required: true },
    refType: { type: String, default: '' }, // food_order | quick_order | taxi_ride | taxi_parcel
    refId: { type: String, required: true, index: true },
    refLabel: { type: String, default: '' },
    waived: { type: Map, of: Number, default: {} },
    totalSaved: { type: Number, default: 0 },
    status: { type: String, enum: ['used', 'reverted'], default: 'used' },
    revertedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'membership_usage' },
);
usageSchema.index({ refType: 1, refId: 1 }, { unique: true });

export const MembershipPlan = mongoose.models.MembershipPlan || mongoose.model('MembershipPlan', planSchema);
export const UserMembership = mongoose.models.UserMembership || mongoose.model('UserMembership', membershipSchema);
export const MembershipUsage = mongoose.models.MembershipUsage || mongoose.model('MembershipUsage', usageSchema);
