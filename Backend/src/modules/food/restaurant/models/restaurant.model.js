import mongoose from "mongoose";
import { outletGstPlugin } from '../../../../utils/outletGst.js';
import { buildLocationSchema } from "../../../../core/location/location.schema.js";
import { zoneScopePlugin, byFields } from '../../../../core/admin/zoneScope.js';
import { addPublicCode } from '../../../../utils/publicCode.js';

const normalizeRatingValue = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(5, Number(numeric.toFixed(1))));
};

const restaurantSchema = new mongoose.Schema(
  {
    /** Admin-chosen position, see core/displayOrder. */
    displayRank: { type: Number },
    restaurantName: {
      type: String,
      required: true,
      trim: true,
    },
    ownerName: {
      type: String,
      required: true,
      trim: true,
    },
    ownerEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    ownerPhone: {
      type: String,
      trim: true,
      required: true,
    },
    // Normalized fields for fast lookup + uniqueness guarantees.
    // These are derived from restaurantName/ownerPhone at write time.
    restaurantNameNormalized: {
      type: String,
      trim: true,
    },
    ownerPhoneDigits: {
      type: String,
      trim: true,
    },
    ownerPhoneLast10: {
      type: String,
      trim: true,
    },
    primaryContactNumber: {
      type: String,
      trim: true,
    },
    pureVegRestaurant: {
      type: Boolean,
      required: true,
      default: false,
    },
    dietaryType: {
      type: String,
      enum: ["veg", "non_veg", "mixed"],
    },
    addressLine1: {
      type: String,
    },
    addressLine2: {
      type: String,
    },
    area: {
      type: String,
    },
    city: {
      type: String,
    },
    state: {
      type: String,
    },
    pincode: {
      type: String,
    },
    landmark: {
      type: String,
    },
    cuisines: {
      type: [String],
      default: [],
    },
    /**
     * Operational toggle controlled by restaurant dashboard.
     * When false, restaurant is shown as offline / not accepting orders even within open hours.
     * Off until the restaurant goes online itself.
     */
    isAcceptingOrders: {
      type: Boolean,
      default: false,
      index: true,
    },
    /** Last 'open' / 'closed' the opening hours were in (services/autoOnline.service.js flips the toggle on a change). */
    autoHoursState: {
      type: String,
      enum: ['open', 'closed'],
    },
    panNumber: {
      type: String,
    },
    nameOnPan: {
      type: String,
    },
    gstRegistered: {
      type: Boolean,
      default: false,
    },
    gstNumber: {
      type: String,
    },
    gstLegalName: {
      type: String,
    },
    gstAddress: {
      type: String,
    },
    fssaiNumber: {
      type: String,
    },
    fssaiExpiry: {
      type: Date,
    },
    accountNumber: {
      type: String,
    },
    ifscCode: {
      type: String,
    },
    accountHolderName: {
      type: String,
    },
    accountType: {
      type: String,
    },
    upiId: {
      type: String,
      trim: true,
    },
    upiQrImage: {
      type: String,
      trim: true,
    },
    menuImages: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    menuPdf: {
      type: String,
    },
    coverImages: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    profileImage: {
      type: String,
    },
    imagePublicIds: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    fcmTokens: {
      type: [String],
      default: [],
    },
    fcmTokenMobile: {
      type: [String],
      default: [],
    },
    /** GeoJSON point used for distance queries. */
    location: {
      type: buildLocationSchema(),
      default: undefined,
    },
    /** Optional service zone id (can be computed from location). */
    zoneId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FoodZone",
      index: true,
    },
    businessModel: {
      type: String,
      trim: true,
    },
    /**
     * Multi-outlet: an extra outlet points at the owner's main restaurant. The owner logs in once
     * (main restaurant's phone) and switches between outlets. Branches do not hold the unique phone.
     */
    parentRestaurantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FoodRestaurant",
      index: true,
    },
    /** Outlets the owner listed while onboarding; created (copying this restaurant) when it is first approved. */
    plannedOutlets: {
      type: [{ _id: false, restaurantName: { type: String, trim: true, required: true } }],
      default: undefined,
    },
    panImage: {
      type: String,
    },
    gstImage: {
      type: String,
    },
    fssaiImage: {
      type: String,
    },
    /** Per-restaurant packaging fee charged to customer (falls back to global fee settings). */
    packagingFee: { type: Number, min: 0 },
    // What the restaurant entered: kitchen preparation time. Customers see estimatedDeliveryTime (= prep + travel).
    prepTime: { type: String },
    prepTimeMinutes: { type: Number },
    estimatedDeliveryTime: { type: String },
    /** Numeric delivery time in minutes for filtering/sorting. */
    estimatedDeliveryTimeMinutes: { type: Number, index: true },
    featuredDish: { type: String },
    featuredPrice: { type: Number },
    /** Median price of this restaurant's available menu items — used as "price for one" in listings. Recalculated on menu changes. */
    avgPriceForOne: { type: Number, default: 0 },
    offer: { type: String },
    /** Rating fields for filtering/sorting (defaults to 0 if never rated). */
    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
      index: true,
      set: normalizeRatingValue,
    },
    totalRatings: { type: Number, default: 0, min: 0 },
    /** Sum of all dish ratings (rating = ratingSum / totalRatings). */
    ratingSum: { type: Number, min: 0 },
    diningSettings: {
      isEnabled: { type: Boolean, default: false },
      maxGuests: { type: Number, default: 6 },
      diningType: { type: [String], default: ["family-dining"] },
    },
    menu: {
      sections: { type: Array, default: [] },
    },
    /** Approved with legal documents still missing: hidden from customers / no jobs until admin's Full Approve. */
    docsHold: { type: Boolean, default: false },
    /** Categories this restaurant switched off for itself: their items are hidden from customers, the restaurant still sees them. */
    hiddenCategoryIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "banned"],
      default: "pending",
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    bannedAt: {
      type: Date,
    },
    approvedAt: {
      type: Date,
    },
    rejectedAt: {
      type: Date,
    },
    rejectionReason: {
      type: String,
      trim: true,
    },
    pendingUpdateReason: {
      type: String,
      trim: true,
    },
    profileReviewStatus: {
      type: String,
      enum: ["pending"],
      default: undefined,
      index: true,
    },
    pendingProfile: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
    },
    onboardingStatus: {
      type: String,
      enum: [
        "NOT_STARTED",
        "IN_PROGRESS",
        "SUBMITTED",
        "UNDER_REVIEW",
        "APPROVED",
        "REJECTED",
      ],
      default: "NOT_STARTED",
      index: true,
    },
    currentStep: {
      type: Number,
      min: 1,
      max: 3,
      default: 1,
    },
    completedSteps: {
      type: [Number],
      default: [],
    },
    // Admin-managed partner terms the restaurant accepted when submitting onboarding.
    partnerPolicyAcceptance: {
      version: { type: Number },
      title: { type: String },
      content: { type: String },
      checkboxText: { type: String },
      acceptedAt: { type: Date },
    },
    submittedAt: {
      type: Date,
    },
    verifiedAt: {
      type: Date,
    },
    adminRemarks: {
      type: String,
      trim: true,
    },
    rejectionStep: {
      type: Number,
      min: 1,
      max: 3,
    },
    onboarding: {
      step1: { type: mongoose.Schema.Types.Mixed, default: undefined },
      step2: { type: mongoose.Schema.Types.Mixed, default: undefined },
      step3: { type: mongoose.Schema.Types.Mixed, default: undefined },
    },
  },
  {
    collection: "food_restaurants",
    timestamps: true,
  },
);

restaurantSchema.pre("validate", function normalizeDerivedFields(next) {
  if (typeof this.ownerEmail === "string" && !this.ownerEmail.trim()) {
    this.ownerEmail = undefined;
  }

  const name =
    typeof this.restaurantName === "string" ? this.restaurantName : "";
  const normalizedName = name.trim().toLowerCase().replace(/\s+/g, " ");
  this.restaurantNameNormalized = normalizedName || undefined;

  const phoneRaw =
    typeof this.ownerPhone === "string" || typeof this.ownerPhone === "number"
      ? String(this.ownerPhone)
      : "";
  const digits = phoneRaw.replace(/\D/g, "").slice(-15); // guard against country prefixes
  // Outlets of an owner share the main restaurant's phone, so only the main one keeps the unique keys.
  this.ownerPhoneDigits = digits && !this.parentRestaurantId ? digits : undefined;
  this.ownerPhoneLast10 = digits && !this.parentRestaurantId ? digits.slice(-10) : undefined;

  // Keep `location` in sync when flat address fields exist (backward-compatible migration).
  // Prefer explicit location.* fields if provided.
  const hasAnyFlatAddress =
    this.addressLine1 ||
    this.addressLine2 ||
    this.area ||
    this.city ||
    this.state ||
    this.pincode ||
    this.landmark;
  if (this.location) {
    // If a location object exists but has no usable geo coordinates,
    // keep flat address fields only and drop location to avoid 2dsphere write errors.
    const hasCoordinates =
      Array.isArray(this.location.coordinates) &&
      this.location.coordinates.length === 2 &&
      this.location.coordinates.every(
        (n) => typeof n === "number" && Number.isFinite(n),
      );
    const hasLatLng =
      typeof this.location.latitude === "number" &&
      Number.isFinite(this.location.latitude) &&
      typeof this.location.longitude === "number" &&
      Number.isFinite(this.location.longitude);
    if (!hasCoordinates && !hasLatLng) {
      if (!this.addressLine1 && this.location.addressLine1)
        this.addressLine1 = this.location.addressLine1;
      if (!this.addressLine2 && this.location.addressLine2)
        this.addressLine2 = this.location.addressLine2;
      if (!this.area && this.location.area) this.area = this.location.area;
      if (!this.city && this.location.city) this.city = this.location.city;
      if (!this.state && this.location.state) this.state = this.location.state;
      if (!this.pincode && this.location.pincode)
        this.pincode = this.location.pincode;
      if (!this.landmark && this.location.landmark)
        this.landmark = this.location.landmark;
      this.location = undefined;
    }
  }

  if (this.location) {
    // Sync coords <-> lat/lng
    const lat =
      typeof this.location.latitude === "number"
        ? this.location.latitude
        : undefined;
    const lng =
      typeof this.location.longitude === "number"
        ? this.location.longitude
        : undefined;
    if (
      (!this.location.coordinates || this.location.coordinates.length !== 2) &&
      typeof lng === "number" &&
      typeof lat === "number"
    ) {
      this.location.coordinates = [lng, lat];
    }
    if (
      Array.isArray(this.location.coordinates) &&
      this.location.coordinates.length === 2
    ) {
      const [clng, clat] = this.location.coordinates;
      if (typeof this.location.latitude !== "number" && Number.isFinite(clat))
        this.location.latitude = clat;
      if (typeof this.location.longitude !== "number" && Number.isFinite(clng))
        this.location.longitude = clng;
    }

    // Sync flat -> location for address fields if location fields are empty.
    if (hasAnyFlatAddress) {
      if (!this.location.addressLine1 && this.addressLine1)
        this.location.addressLine1 = this.addressLine1;
      if (!this.location.addressLine2 && this.addressLine2)
        this.location.addressLine2 = this.addressLine2;
      if (!this.location.area && this.area) this.location.area = this.area;
      if (!this.location.city && this.city) this.location.city = this.city;
      if (!this.location.state && this.state) this.location.state = this.state;
      if (!this.location.pincode && this.pincode)
        this.location.pincode = this.pincode;
      if (!this.location.landmark && this.landmark)
        this.location.landmark = this.landmark;
    }
  }

  // Derive estimatedDeliveryTimeMinutes from the human string if not explicitly set.
  // Accepts formats like "25-30 mins", "30 mins", "45".
  if (
    this.estimatedDeliveryTimeMinutes === undefined ||
    this.estimatedDeliveryTimeMinutes === null
  ) {
    const raw =
      typeof this.estimatedDeliveryTime === "string"
        ? this.estimatedDeliveryTime
        : "";
    const match = raw.match(/(\d{1,3})/);
    if (match) {
      const minutes = parseInt(match[1], 10);
      if (Number.isFinite(minutes)) {
        this.estimatedDeliveryTimeMinutes = minutes;
      }
    }
  }
  next();
});

restaurantSchema.index({ ownerPhone: 1 });
restaurantSchema.index({ ownerPhoneLast10: 1 }, {
  unique: true,
  partialFilterExpression: {
    ownerPhoneLast10: { $type: "string", $ne: "" },
  },
});
restaurantSchema.index({ ownerEmail: 1 }, {
  unique: true,
  sparse: true,
  partialFilterExpression: {
    ownerEmail: { $type: "string", $ne: "" },
  },
});
restaurantSchema.index({ restaurantName: 1 });
restaurantSchema.index({ restaurantNameNormalized: 1 });
restaurantSchema.index({ city: 1 });
restaurantSchema.index({ "location.city": 1 });
restaurantSchema.index({ location: "2dsphere" });
restaurantSchema.index({ restaurantName: 1, ownerPhone: 1 });
// Enforce uniqueness at the database level to avoid race conditions in registration.
// Uses partial filter to avoid blocking older documents that may not yet have normalized fields.
restaurantSchema.index(
  { restaurantNameNormalized: 1, ownerPhoneLast10: 1 },
  {
    unique: true,
    partialFilterExpression: {
      restaurantNameNormalized: { $type: "string" },
      ownerPhoneLast10: { $type: "string" },
    },
  },
);
restaurantSchema.index({ status: 1, createdAt: -1 });
restaurantSchema.index({ status: 1, city: 1, createdAt: -1 });
restaurantSchema.index({ status: 1, restaurantName: 1 });
restaurantSchema.index({ restaurantName: 'text', cuisines: 'text' }, { weights: { restaurantName: 10, cuisines: 3 } });
restaurantSchema.index({ status: 1, "location.city": 1, createdAt: -1 });

export const RESTAURANT_GST = {
  parent: 'parentRestaurantId', number: 'gstNumber', fields: ['gstRegistered', 'gstNumber', 'gstLegalName', 'gstAddress', 'gstImage'],
};
restaurantSchema.plugin(zoneScopePlugin, { filter: byFields('food', 'zoneId') });
addPublicCode(restaurantSchema, 'REST');
restaurantSchema.plugin(outletGstPlugin, RESTAURANT_GST);
export const FoodRestaurant = mongoose.model(
  "FoodRestaurant",
  restaurantSchema,
);
