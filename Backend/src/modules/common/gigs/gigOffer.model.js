import mongoose from 'mongoose';
import { zoneScopePlugin, byPartnerZones } from '../../../core/admin/zoneScope.js';

/** The admin's "full day" offer: book and work this many gig hours in a day, get a fixed extra amount. One document. */
const gigOfferSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },
    isActive: { type: Boolean, default: false },
    amount: { type: Number, default: 400, min: 1 },
    requiredMinutes: { type: Number, default: 720, min: 60, max: 1440 },
    /** Short breaks (network, phone restart) forgiven at the end of the day. */
    graceMinutes: { type: Number, default: 30, min: 0 },
    /** Rejected orders allowed in the day; null = no such rule. */
    maxRejects: { type: Number, default: 1, min: 0 },
    /** Whose riders get the offer. Food, Marketplace and Taxi have separate zone lists. */
    zones: {
      food: { type: [mongoose.Schema.Types.ObjectId], default: [] },
      quickCommerce: { type: [mongoose.Schema.Types.ObjectId], default: [] },
      taxi: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    },
    /** What the admin writes in the rider's popup. Amount and hours are shown from the fields above. */
    popupTitle: { type: String, trim: true, default: 'Full Day Offer' },
    message: { type: String, trim: true, default: 'Poore din gig slot book karke kaam karein aur order ki kamai ke upar se extra paise payein.' },
    rules: {
      type: [String],
      default: [
        'Duty ke dauran GPS ON rakhein aur app chalu rakhein.',
        'Apne zone ke andar rahein. Zone se bahar ka time nahi ginega.',
        'Limit se zyada order reject karne par us din ka offer khatam ho jayega.',
        'Offer ki amount admin ke approve karne ke baad wallet mein aayegi.',
      ],
    },
    /** Shifts that began before this moment are not in the offer, so nobody starts with hours already lost. */
    activeSince: { type: Date },
  },
  { collection: 'gig_offers', timestamps: true },
);

/** One rider's progress on one day. The terms are copied in, so later edits never change a day already started. */
const gigOfferDaySchema = new mongoose.Schema(
  {
    partnerId: { type: mongoose.Schema.Types.ObjectId, required: true },
    date: { type: String, required: true }, // YYYY-MM-DD (IST)
    // The rider's zones that are in the offer (same field names as the rider); time inside any of them counts.
    zone: { type: mongoose.Schema.Types.ObjectId, default: null },
    quickZoneId: { type: mongoose.Schema.Types.ObjectId, default: null },
    taxiZoneId: { type: mongoose.Schema.Types.ObjectId, default: null },
    amount: { type: Number, required: true },
    requiredMinutes: { type: Number, required: true },
    graceMinutes: { type: Number, required: true },
    maxRejects: { type: Number, default: null },
    bookedMinutes: { type: Number, required: true },
    slots: { type: [{ _id: false, startAt: Date, endAt: Date }], default: [] },
    endsAt: { type: Date, required: true },
    workedMinutes: { type: Number, default: 0 },
    /** Number of the last clock minute counted: two server processes cannot count the same minute twice. */
    lastMinute: { type: Number, default: 0 },
    pauseReason: { type: String, default: '' },
    rejectedOrders: { type: [String], default: [] },
    status: { type: String, enum: ['running', 'completed', 'failed', 'paid'], default: 'running' },
    failReason: { type: String, default: '' },
    completedAt: { type: Date },
    paidAt: { type: Date },
    paidBy: { type: mongoose.Schema.Types.ObjectId },
  },
  { collection: 'gig_offer_days', timestamps: true },
);
gigOfferDaySchema.index({ partnerId: 1, date: 1 }, { unique: true });
gigOfferDaySchema.index({ status: 1, date: -1 });
gigOfferDaySchema.plugin(zoneScopePlugin, { filter: byPartnerZones });

export const GigOffer = mongoose.models.GigOffer || mongoose.model('GigOffer', gigOfferSchema);
export const GigOfferDay = mongoose.models.GigOfferDay || mongoose.model('GigOfferDay', gigOfferDaySchema);
