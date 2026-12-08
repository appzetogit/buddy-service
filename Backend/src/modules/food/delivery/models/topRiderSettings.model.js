import mongoose from 'mongoose';

/** One document: how "Top Rated" riders are offered Food and Marketplace orders first. */
const schema = new mongoose.Schema({
    key: { type: String, default: 'default', unique: true },
    enabled: { type: Boolean, default: false },
    radiusKm: { type: Number, default: 5, min: 1, max: 60 },
    waitSeconds: { type: Number, default: 30, min: 15, max: 60 },
    /** Riders rated at least this (with enough ratings) are top rated automatically; 0 = only the admin's picks. */
    autoMinRating: { type: Number, default: 4.5, min: 0, max: 5 },
    autoMinRatings: { type: Number, default: 10, min: 1, max: 10000 },
}, { collection: 'food_top_rider_settings', timestamps: true });

export const TopRiderSettings = mongoose.model('TopRiderSettings', schema);
