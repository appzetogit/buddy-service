import mongoose from 'mongoose';
import { buildLocationSchema } from '../../../../core/location/location.schema.js';
import { zoneScopePlugin, byPartnerZones } from '../../../../core/admin/zoneScope.js';

const normalizeRatingValue = (value) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 0;
    return Math.max(0, Math.min(5, Number(numeric.toFixed(1))));
};

const deliveryPartnerSchema = new mongoose.Schema(
    {
        identityId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'BuddyIdentity',
            default: null,
            index: true,
            sparse: true
        },
        name: {
            type: String,
            required: true,
            trim: true
        },
        phone: {
            type: String,
            required: true,
            trim: true,
            unique: true
        },
        email: { type: String, trim: true },
        countryCode: {
            type: String,
            default: '+91'
        },
        address: {
            type: String
        },
        city: {
            type: String
        },
        state: {
            type: String
        },
        vehicleType: {
            type: mongoose.Schema.Types.Mixed
        },
        vehicleName: {
            type: String
        },
        vehicleNumber: {
            type: String,
            unique: true,
            sparse: true
        },
        /**
         * The rider's taxi vehicle, from the taxi vehicle they registered. Kept apart from the Food
         * vehicle above because one rider can drive a bike for Food and a car for taxi; ride matching
         * accepts either (see taxi/shared/driverRideFilters.js).
         */
        /** The admin approved the rider's Taxi service (separate from the Food approval in `status`). */
        taxiApproved: {
            type: Boolean
        },
        taxiVehicleType: {
            type: mongoose.Schema.Types.Mixed
        },
        taxiVehicleName: {
            type: String
        },
        taxiVehicleNumber: {
            type: String
        },
        /**
         * The kinds of taxi work the rider chose: city, outstation, parcel. Unset means all (riders
         * from before the choice existed).
         */
        taxiServiceCategories: {
            type: [{ type: String, enum: ['city', 'outstation', 'parcel'] }],
            default: undefined,
        },
        panNumber: {
            type: String
        },
        aadharNumber: {
            type: String
        },
        drivingLicenseNumber: {
            type: String,
            trim: true
        },
        profilePhoto: {
            type: String
        },
        fcmTokens: {
            type: [String],
            default: []
        },
        fcmTokenMobile: {
            type: [String],
            default: []
        },
        aadharPhoto: {
            type: String
        },
        panPhoto: {
            type: String
        },
        drivingLicensePhoto: {
            type: String
        },
        /** Approved with legal documents still missing: hidden from customers / no jobs until admin's Full Approve. */
        docsHold: { type: Boolean, default: false },
        status: {
            type: String,
            enum: ['pending', 'approved', 'rejected'],
            default: 'pending'
        },
        rejectionReason: { type: String },
        rejectedAt: { type: Date },
        approvedAt: { type: Date },
        bankAccountHolderName: { type: String },
        bankAccountNumber: { type: String },
        bankIfscCode: { type: String },
        bankName: { type: String },
        upiId: { type: String },
        upiQrCode: { type: String },
        imagePublicIds: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
        availabilityStatus: {
            type: String,
            enum: ['online', 'offline'],
            default: 'offline'
        },
        /**
         * Which delivery jobs the rider chose to take while online. Unset means
         * both — partners (and app versions) from before the choice existed.
         */
        deliveryServices: {
            type: [{ type: String, enum: ['food', 'quickCommerce', 'taxi'] }],
            default: undefined,
        },
        /**
         * Socket-derived liveness, written on connect/disconnect and refreshed by the client
         * heartbeat. `availabilityStatus` alone is an explicit API toggle with no liveness
         * signal, so a partner who force-quits the app stays 'online' forever and keeps
         * absorbing offers into the void.
         *
         * Advisory only for now: dispatch DE-PRIORITISES a partner with stale presence rather
         * than excluding them, so a bug here can never starve the rider pool. Promote to a hard
         * filter once the telemetry is trusted.
         */
        presence: {
            socketConnectedAt: { type: Date },
            lastSeenAt: { type: Date },
            _id: false,
        },
        /**
         * Single source of truth for the partner's live GPS location, written
         * exclusively via saveActorLocation(). `lastLocation`/`lastLat`/`lastLng`/
         * `location` below are deprecated read-compat fields kept only until the
         * Phase 5 cleanup migration removes them - do not write to them anymore.
         */
        currentLocation: {
            type: buildLocationSchema(),
            default: undefined
        },
        lastLocationAt: { type: Date },
        // Deprecated - superseded by currentLocation. Read-only during migration window.
        lastLocation: {
            type: { type: String, enum: ['Point'] },
            coordinates: { type: [Number] }
        },
        lastLat: { type: Number },
        lastLng: { type: Number },
        referralCode: { type: String, index: true },
        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodDeliveryPartner',
            default: null,
            index: true
        },
        referralCount: { type: Number, default: 0, min: 0 },
        rating: {
            type: Number,
            default: 0,
            min: 0,
            max: 5,
            set: normalizeRatingValue
        },
        totalRatings: { type: Number, default: 0, min: 0 },
        /** Admin pick: gets nearby orders before other riders (see topRider.service). */
        topRated: { type: Boolean, default: false },
        employmentType: {
            type: String,
            enum: ['per_order', 'salary', 'seller_base'],
            default: 'per_order'
        },
        salaryDuration: {
            type: String,
            enum: ['weekly', 'monthly'],
            default: 'weekly'
        },
        /** Fixed salary amount set by admin when employmentType is salary */
        salaryAmount: {
            type: Number,
            default: 0,
            min: 0
        },
        zone: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodZone',
            default: null
        },
        // The same city's zone in the other two services (their zones are separate lists).
        quickZoneId: { type: mongoose.Schema.Types.ObjectId, default: null },
        taxiZoneId: { type: mongoose.Schema.Types.ObjectId, default: null },
        isVerified: {
            type: Boolean,
            default: true
        },
        // Deprecated - superseded by currentLocation. No default: an absent
        // location must never be mistaken for a real point at [0,0] (Null Island).
        location: {
            type: {
                type: String,
                enum: ["Point"],
            },
            coordinates: {
                type: [Number],
                default: undefined,
            },
        },
        submissionHistory: {
            type: [
                {
                    submittedAt: { type: Date, default: null },
                    resubmittedAt: { type: Date, default: null },
                    previousStatus: { type: String, default: '', trim: true },
                    previousRejectionReason: { type: String, default: '', trim: true },
                    status: { type: String, default: 'pending', trim: true },
                },
            ],
            default: [],
        },
        selfieCheck: {
            completedSinceLastSelfie: { type: Number, default: 0 },
            required: { type: Boolean, default: false },
            requiredAt: { type: Date, default: null },
            lastSelfieUrl: { type: String, default: '' },
            lastSelfieAt: { type: Date, default: null },
            lastService: { type: String, default: '' },
        },
    },
    {
        collection: 'buddy_deliveries',
        timestamps: true
    }
);

// Indices
deliveryPartnerSchema.index({ currentLocation: '2dsphere' });
// Deprecated indices - kept until the deprecated fields above are dropped (Phase 5).
deliveryPartnerSchema.index({ lastLocation: '2dsphere' });
deliveryPartnerSchema.index({ location: '2dsphere' });

deliveryPartnerSchema.plugin(zoneScopePlugin, { filter: byPartnerZones });
export const FoodDeliveryPartner = mongoose.model('FoodDeliveryPartner', deliveryPartnerSchema);

/** Mongo filter for partners who take `service` jobs (no saved choice = all). */
export const takesDeliveryService = (service) => ({
    $or: [{ deliveryServices: null }, { deliveryServices: { $size: 0 } }, { deliveryServices: service }],
});

