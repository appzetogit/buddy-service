import mongoose from 'mongoose';

export const POLICY_AUDIENCES = ['restaurant', 'seller'];

// One document per audience. `version` goes up whenever the wording changes, so an acceptance
// always says which text the partner agreed to.
const partnerPolicySchema = new mongoose.Schema(
  {
    audience: { type: String, enum: POLICY_AUDIENCES, required: true, unique: true },
    title: { type: String, trim: true, default: '' },
    content: { type: String, default: '' }, // plain text; shown with line breaks, never as HTML
    checkboxText: { type: String, trim: true, default: '' },
    buttonText: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, default: false },
    version: { type: Number, default: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

export const PartnerPolicy =
  mongoose.models.PartnerPolicy || mongoose.model('PartnerPolicy', partnerPolicySchema);
