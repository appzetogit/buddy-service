import mongoose from 'mongoose';
import { RIDE_LIVE_STATUS, RIDE_STATUS } from '../../constants/index.js';

const deliverySchema = new mongoose.Schema(
  {
    rideId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TaxiRide',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FoodUser',
      required: true,
      index: true,
    },
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TaxiDriver',
      default: null,
    },
    vehicleTypeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TaxiVehicle',
      default: null,
    },
    vehicleIconType: {
      type: String,
      default: '',
      trim: true,
    },
    vehicleIconUrl: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: Object.values(RIDE_STATUS),
      default: RIDE_STATUS.SEARCHING,
    },
    liveStatus: {
      type: String,
      enum: Object.values(RIDE_LIVE_STATUS),
      default: RIDE_LIVE_STATUS.SEARCHING,
    },
    pickupLocation: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number],
        required: true,
      },
    },
    pickupAddress: {
      type: String,
      default: '',
      trim: true,
    },
    dropLocation: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number],
        required: true,
      },
    },
    dropAddress: {
      type: String,
      default: '',
      trim: true,
    },
    fare: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentMethod: {
      type: String,
      enum: ['cash', 'online'],
      default: 'cash',
      lowercase: true,
      trim: true,
    },
    parcel: {
      category: {
        type: String,
        default: '',
        trim: true,
      },
      weight: {
        type: String,
        default: '',
        trim: true,
      },
      description: {
        type: String,
        default: '',
        trim: true,
      },
      deliveryCategory: {
        type: String,
        default: '',
        trim: true,
      },
      goodsTypeFor: {
        type: String,
        default: '',
        trim: true,
      },
      deliveryScope: {
        type: String,
        enum: ['city', 'outstation'],
        default: 'city',
        lowercase: true,
        trim: true,
      },
      isOutstation: {
        type: Boolean,
        default: false,
      },
      senderName: {
        type: String,
        default: '',
        trim: true,
      },
      senderMobile: {
        type: String,
        default: '',
        trim: true,
      },
      receiverName: {
        type: String,
        default: '',
        trim: true,
      },
      receiverMobile: {
        type: String,
        default: '',
        trim: true,
      },
      /// Photos of the parcel taken by the sender when booking. The app caps
      /// this at two; they are upload URLs rather than inline data so that ride
      /// documents stay small.
      photos: {
        type: [String],
        default: [],
      },
      /// Cash parcels: who hands the driver the money - the sender at pickup
      /// or the receiver at drop. Online payments ignore it.
      cashPayer: {
        type: String,
        enum: ['sender', 'receiver'],
        default: 'sender',
      },
      /// Optional voice note from the sender (up to 30 s), an uploaded .m4a.
      voiceNote: {
        url: { type: String, default: '' },
        durationSec: { type: Number, default: 0 },
      },
      /// Handling notes from the sender ('fragile', 'call before arriving').
      /// Separate from `description`, which names what is inside.
      instructions: {
        type: String,
        default: '',
        trim: true,
      },
      /// Proof the driver collected the parcel. Without it the trip cannot
      /// start -- see `assertParcelProof` in rideService.
      pickupProof: {
        url: { type: String, default: '' },
        at: { type: Date, default: null },
      },
      /// Proof the driver handed it over. Without it the trip cannot complete.
      deliveryProof: {
        url: { type: String, default: '' },
        at: { type: Date, default: null },
      },
      /// Optional multi-pickup stops (max 3: A, B, C -> 1 final drop).
      pickupStops: {
        type: [mongoose.Schema.Types.Mixed],
        default: [],
      },
    },
    waitingMinutes: {
      type: Number,
      default: 0,
      min: 0,
    },
    waitingCharge: {
      type: Number,
      default: 0,
      min: 0,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

// No WhatsApp status plugin here on purpose: a parcel booking creates a Ride and this Delivery copy,
// and the customer must get ONE message. The Ride model sends it.
export const Delivery = mongoose.models.Delivery || mongoose.model('Delivery', deliverySchema);
