import mongoose from 'mongoose';

/**
 * Holds a validated Quick Commerce checkout before the QuickOrder exists.
 * Used for online (Razorpay) payments: pay first, then the order is created - the same
 * pay-then-place flow Food uses with FoodCheckoutSession.
 */
const quickCheckoutSessionSchema = new mongoose.Schema(
  {
    kind: { type: String, default: 'quick', index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodUser', default: null, index: true },
    /** Guest checkout identity (x-quick-session) when there is no logged-in user. */
    sessionId: { type: String, default: '', index: true },
    status: {
      type: String,
      enum: ['pending_payment', 'paid', 'finalizing', 'completed', 'expired', 'failed', 'cancelled'],
      default: 'pending_payment',
      index: true,
    },
    failureReason: { type: String, default: null },
    /** Set once the captured money was given back. */
    refundedAt: { type: Date, default: null },
    /** The place-order request body, replayed once payment is verified. */
    requestBody: { type: mongoose.Schema.Types.Mixed, required: true },
    /** Server-calculated total the customer was asked to pay (source of truth for the charge). */
    /** Amount sent to the gateway. With a wallet split this is total - walletAmount. */
    amountDue: { type: Number, required: true, min: 0 },
    /** Wallet part of a split payment; debited when the order is created after the gateway pays. */
    walletAmount: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: 'INR' },
    /** COD with advance: snapshot of the split taken when the session was opened (amountDue/walletAmount above pay the advance only). */
    cod: {
      percent: { type: Number, default: 0 },
      advanceAmount: { type: Number, default: 0 },
      remainingAmount: { type: Number, default: 0 },
    },
    razorpay: {
      orderId: { type: String, default: '' },
      paymentId: { type: String, default: '' },
      signature: { type: String, default: '' },
      amountPaise: { type: Number, default: 0 },
    },
    quickOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'QuickOrder', default: null, index: true },
    expiresAt: { type: Date, required: true, index: true },
    paidAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  // Stored in Food's checkout-session collection (database collection limit reached); `kind` tells them apart.
  { collection: 'food_checkout_sessions', timestamps: true },
);

quickCheckoutSessionSchema.index({ 'razorpay.orderId': 1 }, { sparse: true });

export const QuickCheckoutSession = mongoose.model('QuickCheckoutSession', quickCheckoutSessionSchema);
