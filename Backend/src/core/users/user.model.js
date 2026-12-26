import mongoose from 'mongoose';
import { buildLocationSchema } from '../location/location.schema.js';

const userAddressSchema = new mongoose.Schema(
    {
        label: {
            type: String,
            // 'Current Location': the web Marketplace saves addresses with it;
            // without it here, every save of such a user failed validation.
            enum: ['Home', 'Office', 'Other', 'Current Location'],
            default: 'Home',
            index: true
        },
        /** What the customer called it ("Mom's place"); empty = show the label. */
        name: {
            type: String,
            default: '',
            trim: true,
            maxlength: 60
        },
        street: {
            type: String,
            required: true,
            trim: true
        },
        additionalDetails: {
            type: String,
            default: '',
            trim: true
        },
        /** Photo of the gate/building, uploaded via POST /v1/uploads/image; the rider sees it. */
        photoUrl: {
            type: String,
            default: '',
            trim: true
        },
        city: {
            type: String,
            required: true,
            trim: true
        },
        state: {
            type: String,
            required: true,
            trim: true
        },
        zipCode: {
            type: String,
            default: '',
            trim: true
        },
        /** Who receives orders here (may be someone else); `phone` is their number. */
        contactName: {
            type: String,
            default: '',
            trim: true,
            maxlength: 60
        },
        phone: {
            type: String,
            default: '',
            trim: true
        },
        location: {
            type: buildLocationSchema(),
            default: undefined
        },
        isDefault: {
            type: Boolean,
            default: false,
            index: true
        }
    },
    { _id: true, timestamps: true }
);

const userSchema = new mongoose.Schema(
    {
        identityId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'BuddyIdentity',
            default: null,
            index: true,
            sparse: true
        },
        phone: {
            type: String,
            required: true,
            trim: true
        },
        countryCode: {
            type: String,
            default: '+91'
        },
        name: {
            type: String
        },
        email: {
            type: String
        },
        profileImage: {
            type: String,
            default: ''
        },
        fcmTokens: {
            type: [String],
            default: []
        },
        fcmTokenMobile: {
            type: [String],
            default: []
        },
        dateOfBirth: {
            type: Date,
            default: null
        },
        anniversary: {
            type: Date,
            default: null
        },
        gender: {
            type: String,
            enum: ['male', 'female', 'other', 'prefer-not-to-say', ''],
            default: ''
        },
        referralCode: {
            type: String,
            index: true
        },
        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodUser',
            default: null,
            index: true
        },
        referralCount: {
            type: Number,
            default: 0,
            min: 0
        },
        isVerified: {
            type: Boolean,
            default: false
        },
        isActive: {
            type: Boolean,
            default: true,
            index: true
        },
        isCodEnabled: {
            type: Boolean,
            default: false,
            index: true
        },
        role: {
            type: String,
            default: 'USER'
        },
        addresses: {
            type: [userAddressSchema],
            default: []
        },
        /** Raw last-known GPS ping, independent of any saved address (see saveActorLocation). */
        currentLocation: {
            type: buildLocationSchema(),
            default: undefined
        },

        // ---- Taxi (rides / parcel) --------------------------------------------------------------
        // Optional fields the taxi module keeps on the same customer record, so one account works
        // across Food, Quick Commerce and Taxi. Food / Quick Commerce never read or write them.
        /** Code a driver is given to start this rider's trips; set on the first ride. */
        rideOtp: { type: String, trim: true, minlength: 4, maxlength: 4, default: null },
        emergencyContacts: {
            type: [
                new mongoose.Schema(
                    {
                        name: { type: String, default: '', trim: true },
                        phone: { type: String, default: '', trim: true },
                        relation: { type: String, default: 'Other', trim: true }
                    },
                    { _id: false }
                )
            ],
            default: []
        },
        governmentIdProof: {
            type: { type: String, enum: ['aadhaar', 'voter_id', 'passport', 'driving_license', 'other', ''], default: '', trim: true },
            imageUrl: { type: String, default: '', trim: true },
            backImageUrl: { type: String, default: '', trim: true },
            fileName: { type: String, default: '', trim: true },
            backFileName: { type: String, default: '', trim: true },
            uploadedAt: { type: Date, default: null },
            backUploadedAt: { type: Date, default: null }
        },
        acquiredByEmployeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'TaxiEmployee', default: null, index: true },
        acquiredByEmployeeCode: { type: String, default: '', trim: true, uppercase: true },
        referredRideCompletionCount: { type: Number, default: 0, min: 0 },
        referralRewardGrantedAt: { type: Date, default: null },
        active: { type: Boolean, default: true },
        deletedAt: { type: Date, default: null },
        deletion_reason: { type: String, default: '', trim: true },
        deletionRequest: {
            status: { type: String, enum: ['none', 'pending', 'approved', 'rejected'], default: 'none', index: true },
            reason: { type: String, default: '', trim: true },
            requestedAt: { type: Date, default: null },
            reviewedAt: { type: Date, default: null },
            reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
            adminNote: { type: String, default: '', trim: true }
        },
        currentRideId: { type: mongoose.Schema.Types.ObjectId, ref: 'TaxiRide', default: null }
    },
    {
        collection: 'buddy_users',
        timestamps: true
    }
);

userSchema.index({ phone: 1 }, { unique: true });
userSchema.index({ 'addresses.location': '2dsphere' });
userSchema.index({ currentLocation: '2dsphere' });
userSchema.index({ deletedAt: 1, createdAt: -1 });
userSchema.index({ acquiredByEmployeeCode: 1 });

export const FoodUser = mongoose.model('FoodUser', userSchema);

