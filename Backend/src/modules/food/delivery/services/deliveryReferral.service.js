import mongoose from 'mongoose';
import { ValidationError } from '../../../../core/auth/errors.js';
import { FoodDeliveryPartner } from '../models/deliveryPartner.model.js';
import { FoodReferralSettings } from '../../admin/models/referralSettings.model.js';
import { DeliveryBonusTransaction } from '../../admin/models/deliveryBonusTransaction.model.js';
import { shortReferralCode } from '../../user/services/userReferral.service.js';

/** The rider's short code ("RAVI4821"), made and saved the first time; older riders had their id. */
export const ensureRiderReferralCode = async (partner) => {
    const current = String(partner?.referralCode || '');
    if (current && !mongoose.Types.ObjectId.isValid(current)) return current;
    for (let i = 0; i < 8; i += 1) {
        const code = shortReferralCode(partner.name);
        // ponytail: check-then-write, same as user codes; add a unique index if two riders ever collide.
        if (!(await FoodDeliveryPartner.exists({ referralCode: code }))) {
            await FoodDeliveryPartner.updateOne({ _id: partner._id }, { $set: { referralCode: code } });
            return code;
        }
    }
    return String(partner._id);
};

/** The rider behind a typed code: a short code or, for links already shared, a partner id. */
export const findRiderByReferralCode = async (code, select = '_id') => {
    const raw = String(code || '').trim();
    if (!raw) return null;
    if (mongoose.Types.ObjectId.isValid(raw)) {
        const byId = await FoodDeliveryPartner.findById(raw).select(select).lean();
        if (byId) return byId;
    }
    return FoodDeliveryPartner.findOne({ referralCode: raw.toUpperCase() }).select(select).lean();
};

export const getDeliveryReferralStats = async (deliveryPartnerId) => {
    const id = String(deliveryPartnerId || '');
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        throw new ValidationError('Delivery partner not found');
    }
    const oid = new mongoose.Types.ObjectId(id);
    const [partner, settingsDoc, bonusAgg] = await Promise.all([
        FoodDeliveryPartner.findById(oid).select('_id name referralCode referralCount').lean(),
        FoodReferralSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean(),
        DeliveryBonusTransaction.aggregate([
            { $match: { deliveryPartnerId: oid, reference: { $regex: /referral/i } } },
            { $group: { _id: null, total: { $sum: '$amount' } } }
        ])
    ]);

    const totalReferralEarnings = bonusAgg?.[0] ? Number(bonusAgg[0].total) : 0;

    const referralCount = Number(partner?.referralCount) || 0;
    const referralLimit = Math.max(0, Number(settingsDoc?.referralLimitDelivery) || 0);

    return {
        referralCode: partner ? await ensureRiderReferralCode(partner) : '',
        referralCount,
        referralLimit,
        remainingReferrals: Math.max(0, referralLimit - referralCount),
        totalReferralEarnings,
        rewardAmount: Math.max(0, Number(settingsDoc?.referralRewardDelivery) || 0)
    };
};

