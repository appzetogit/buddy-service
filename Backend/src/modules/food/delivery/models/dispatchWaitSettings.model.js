import mongoose from 'mongoose';

/** One document: how long Food hunts for a rider, and the "all riders busy - queue my order" option (Food + Marketplace). */
const schema = new mongoose.Schema({
    key: { type: String, default: 'default', unique: true },
    foodNoDriverMinutes: { type: Number, default: 8, min: 1, max: 120 },
    queueEnabled: { type: Boolean, default: true },
    queueMaxMinutes: { type: Number, default: 60, min: 10, max: 360 },
}, { collection: 'food_dispatch_wait_settings', timestamps: true });

export const DispatchWaitSettings = mongoose.model('DispatchWaitSettings', schema);
