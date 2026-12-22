import mongoose from 'mongoose';

/** One pending admin sign-in: the password was right, the 4-digit email code is still to be entered. */
const adminLoginOtpSchema = new mongoose.Schema(
    {
        adminId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
        challengeId: { type: String, required: true, unique: true },
        codeHash: { type: String, required: true },
        expiresAt: { type: Date, required: true },
        attempts: { type: Number, default: 0 },
        resends: { type: Number, default: 0 },
        lastSentAt: { type: Date, default: Date.now }
    },
    { collection: 'admin_login_otps', timestamps: true }
);

adminLoginOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AdminLoginOtp = mongoose.models.AdminLoginOtp || mongoose.model('AdminLoginOtp', adminLoginOtpSchema);
