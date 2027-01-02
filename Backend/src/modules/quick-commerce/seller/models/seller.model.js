import mongoose from "mongoose";
import { outletGstPlugin } from '../../../../utils/outletGst.js';
import { zoneScopePlugin, byFields } from '../../../../core/admin/zoneScope.js';
import { addPublicCode } from '../../../../utils/publicCode.js';

const sellerLocationSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["Point"], default: "Point" },
    coordinates: {
      type: [Number],
      default: undefined,
      validate: {
        validator(value) {
          return (
            !value ||
            (Array.isArray(value) &&
              value.length === 2 &&
              value.every((item) => Number.isFinite(Number(item))))
          );
        },
        message: "location.coordinates must be [lng, lat]",
      },
    },
    latitude: { type: Number },
    longitude: { type: Number },
    formattedAddress: { type: String, trim: true },
    address: { type: String, trim: true },
  },
  { _id: false },
);

const sellerBankInfoSchema = new mongoose.Schema(
  {
    bankName: { type: String, trim: true, default: "" },
    accountHolderName: { type: String, trim: true, default: "" },
    accountNumber: { type: String, trim: true, default: "" },
    ifscCode: { type: String, trim: true, uppercase: true, default: "" },
    accountType: { type: String, trim: true, default: "" },
    upiId: { type: String, trim: true, default: "" },
    upiQrImage: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const sellerDocumentsSchema = new mongoose.Schema(
  {
    panNumber: { type: String, trim: true, uppercase: true, default: "" },
    gstRegistered: { type: Boolean, default: false },
    gstNumber: { type: String, trim: true, uppercase: true, default: "" },
    gstLegalName: { type: String, trim: true, default: "" },
    fssaiNumber: { type: String, trim: true, default: "" },
    fssaiImage: { type: String, trim: true, default: "" },
    fssaiExpiry: { type: Date, default: null },
    medicalLicenseNumber: { type: String, trim: true, default: "" },
    medicalLicenseImage: { type: String, trim: true, default: "" },
    medicalLicenseExpiry: { type: Date, default: null },
    shopLicenseNumber: { type: String, trim: true, default: "" },
    shopLicenseImage: { type: String, trim: true, default: "" },
    shopLicenseExpiry: { type: Date, default: null },
    isDocumentsVerified: { type: Boolean, default: false },
  },
  { _id: false },
);

const sellerShopInfoSchema = new mongoose.Schema(
  {
    businessType: { type: String, trim: true, default: "" },
    alternatePhone: { type: String, trim: true, default: "" },
    supportEmail: { type: String, trim: true, lowercase: true, default: "" },
    openingHours: { type: String, trim: true, default: "" },
    zoneId: { type: mongoose.Schema.Types.ObjectId, default: null },
    zoneSource: { type: String, enum: ["food", "quick", ""], default: "" },
    zoneName: { type: String, trim: true, default: "" },
    shopImage: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const sellerSchema = new mongoose.Schema(
  {
    /** Admin-chosen position, see core/displayOrder. */
    displayRank: { type: Number },
    name: {
      type: String,
      trim: true,
      default: "",
    },
    shopName: {
      type: String,
      trim: true,
      default: "",
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },
    phone: {
      type: String,
      required: true,
      trim: true,
    },
    phoneDigits: {
      type: String,
      trim: true,
    },
    phoneLast10: {
      type: String,
      trim: true,
    },
    /**
     * Normalized copies of `shopInfo.alternatePhone`. A seller signs in with either of their
     * two numbers, so the alternate needs the same indexed digit forms as the primary.
     */
    alternatePhoneDigits: {
      type: String,
      trim: true,
    },
    alternatePhoneLast10: {
      type: String,
      trim: true,
    },
    /** Set on an extra outlet: the main seller (the one who logs in with the phone). Outlets share the owner, bank, documents and location of the main seller. */
    parentSellerId: { type: mongoose.Schema.Types.ObjectId, ref: "Seller", default: undefined, index: true },
    /** Outlet names the owner listed while onboarding; they become real outlets when the main seller is first approved. */
    plannedOutlets: { type: [{ _id: false, shopName: { type: String, trim: true }, openingHours: { type: String, trim: true }, shopImage: { type: String, trim: true }, businessCategoryIds: { type: [String], default: undefined } }], default: undefined },
    role: {
      type: String,
      default: "SELLER",
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    /** Seller's own "accepting orders" switch (seller app). Off = closed for instant orders even inside
     * the opening hours; scheduled orders still go by the hours (same rule as Food). Off until the seller switches it on. */
    isAcceptingOrders: {
      type: Boolean,
      default: false,
    },
    approved: {
      type: Boolean,
      default: true,
    },
    /** Approved with legal documents still missing: hidden from customers / no jobs until admin's Full Approve. */
    docsHold: { type: Boolean, default: false },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending", "approved", "rejected"],
      default: "approved",
    },
    // Admin-managed partner terms the seller accepted when submitting onboarding.
    partnerPolicyAcceptance: {
      version: { type: Number },
      title: { type: String },
      content: { type: String },
      checkboxText: { type: String },
      acceptedAt: { type: Date },
    },
    onboardingSubmitted: {
      type: Boolean,
      default: false,
    },
    approvalNotes: {
      type: String,
      trim: true,
      default: "",
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    wasEverApproved: {
      type: Boolean,
      default: false,
    },
    pendingProfileChanges: {
      hasPendingUpdate: { type: Boolean, default: false },
      proposed: { type: mongoose.Schema.Types.Mixed, default: null },
      previous: { type: mongoose.Schema.Types.Mixed, default: null },
      changeTypes: { type: [String], default: [] },
      reason: { type: String, trim: true, default: "" },
      requestedAt: { type: Date, default: null },
    },
    location: {
      type: sellerLocationSchema,
      default: undefined,
    },
    bankInfo: {
      type: sellerBankInfoSchema,
      default: () => ({}),
    },
    documents: {
      type: sellerDocumentsSchema,
      default: () => ({}),
    },
    shopInfo: {
      type: sellerShopInfoSchema,
      default: () => ({}),
    },
    /**
     * Business categories the seller works in. They are the admin-made cards of Marketplace > Fast Fav & More
     * (quick_home_tiles). A seller picks any number of them; customers open a card to see the shops that picked it.
     * `shopInfo.businessType` (free text) is the older field and is left untouched.
     */
    businessCategoryIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "quick_home_tile" }],
      default: [],
    },
    lastLogin: {
      type: Date,
      default: null,
    },
    fcmTokens: {
      type: [String],
      default: [],
    },
    fcmTokenMobile: {
      type: [String],
      default: [],
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    accountStatus: {
      type: String,
      enum: ["active", "deleted"],
      default: "active",
    },

    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    totalRatings: {
      type: Number,
      default: 0,
      min: 0,
    },
    /** Sum of all product ratings (rating = ratingSum / totalRatings). */
    ratingSum: { type: Number, min: 0 },
    finance: {
      ledgerBalance: { type: Number, default: 0 },
      ledgerSeeded: { type: Boolean, default: false },
      lastLedgerAt: { type: Date, default: null },
    },
  },
  {
    collection: 'quick_seller_profiles',
    timestamps: true,
  },
);

sellerSchema.pre("validate", function normalizeSeller(next) {
  const phoneRaw =
    typeof this.phone === "string" || typeof this.phone === "number"
      ? String(this.phone)
      : "";
  const digits = phoneRaw.replace(/\D/g, "").slice(-15);
  this.phoneDigits = digits || undefined;
  this.phoneLast10 = digits ? digits.slice(-10) : undefined;

  const alternateDigits = String(this.shopInfo?.alternatePhone || "")
    .replace(/\D/g, "")
    .slice(-15);
  this.alternatePhoneDigits = alternateDigits || undefined;
  this.alternatePhoneLast10 = alternateDigits
    ? alternateDigits.slice(-10)
    : undefined;

  if (this.email) {
    this.email = String(this.email).trim().toLowerCase();
  }

  // An outlet shares the main seller's phone and has no email of its own: keep it out of the unique phone/email indexes.
  // A deleted seller gives them up too, so the admin can add a seller with that phone again.
  if (this.parentSellerId || this.accountStatus === "deleted") {
    this.phoneDigits = undefined;
    this.phoneLast10 = undefined;
    this.alternatePhoneDigits = undefined;
    this.alternatePhoneLast10 = undefined;
    this.email = undefined;
  }

  if (this.bankInfo) {
    if (this.bankInfo.accountNumber) {
      this.bankInfo.accountNumber = String(this.bankInfo.accountNumber)
        .replace(/\s|-/g, "")
        .trim();
    }
    if (this.bankInfo.ifscCode) {
      this.bankInfo.ifscCode = String(this.bankInfo.ifscCode)
        .trim()
        .toUpperCase();
    }
    if (this.bankInfo.upiId) {
      this.bankInfo.upiId = String(this.bankInfo.upiId).trim();
    }
  }

  if (this.documents) {
    if (this.documents.panNumber) {
      this.documents.panNumber = String(this.documents.panNumber)
        .trim()
        .toUpperCase();
    }
    if (this.documents.gstNumber) {
      this.documents.gstNumber = String(this.documents.gstNumber)
        .trim()
        .toUpperCase();
    }
  }

  if (this.shopInfo?.supportEmail) {
    this.shopInfo.supportEmail = String(this.shopInfo.supportEmail)
      .trim()
      .toLowerCase();
  }

  if (this.location) {
    const lat =
      typeof this.location.latitude === "number"
        ? this.location.latitude
        : undefined;
    const lng =
      typeof this.location.longitude === "number"
        ? this.location.longitude
        : undefined;

    if (
      (!Array.isArray(this.location.coordinates) ||
        this.location.coordinates.length !== 2) &&
      Number.isFinite(lat) &&
      Number.isFinite(lng)
    ) {
      this.location.coordinates = [lng, lat];
    }

    if (
      Array.isArray(this.location.coordinates) &&
      this.location.coordinates.length === 2
    ) {
      const [coordLng, coordLat] = this.location.coordinates;
      if (
        typeof this.location.latitude !== "number" &&
        Number.isFinite(coordLat)
      ) {
        this.location.latitude = coordLat;
      }
      if (
        typeof this.location.longitude !== "number" &&
        Number.isFinite(coordLng)
      ) {
        this.location.longitude = coordLng;
      }
    }
  }

  next();
});

sellerSchema.index({ phoneDigits: 1 }, { unique: true, sparse: true });
sellerSchema.index({ phoneLast10: 1 });
// Login resolves a seller from either number, and no two sellers may claim the same alternate.
sellerSchema.index({ alternatePhoneLast10: 1 }, { unique: true, sparse: true });
sellerSchema.index({ alternatePhoneDigits: 1 });
sellerSchema.index({ email: 1 }, { unique: true, sparse: true });
sellerSchema.index({ location: "2dsphere" });
// Admin seller-requests grid filters by approvalStatus and sorts by createdAt.
sellerSchema.index({ approvalStatus: 1, createdAt: -1 });
sellerSchema.index({ businessCategoryIds: 1, approvalStatus: 1 });
// Sellers are resolved by delivery zone in fanout/zone flows.
sellerSchema.index({ "shopInfo.zoneId": 1 });

sellerSchema.plugin(outletGstPlugin, {
  parent: 'parentSellerId', number: 'documents.gstNumber', fields: ['documents.gstRegistered', 'documents.gstNumber', 'documents.gstLegalName'],
});
sellerSchema.plugin(zoneScopePlugin, { filter: byFields('quick', 'shopInfo.zoneId') });
addPublicCode(sellerSchema, 'SELL');
export const Seller = mongoose.model('Seller', sellerSchema, 'quick_sellers');
