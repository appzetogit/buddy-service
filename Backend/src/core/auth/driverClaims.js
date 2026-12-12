import { BuddyIdentity } from '../identity/buddyIdentity.model.js';
import { resolvePartnerFromAccountId } from '../../modules/taxi/shared/partner.js';

const lookups = {
    findIdentity: (id) => BuddyIdentity.findById(id).select('onboardingComplete').lean(),
    findPartner: resolvePartnerFromAccountId,
};

/**
 * A token issued while a driver was still registering carries the identity id as `userId`, and the
 * app keeps it after admin approval. Point it at the delivery-partner profile, as a fresh login would.
 */
export const healDriverClaims = async (claims, { findIdentity, findPartner } = lookups) => {
    if (claims?.role !== 'DRIVER' || !claims.identityId || String(claims.userId) !== String(claims.identityId)) {
        return claims;
    }
    const identity = await findIdentity(claims.identityId);
    if (!identity?.onboardingComplete) return claims;
    const partner = await findPartner(claims.identityId);
    if (!partner) return claims;
    return { ...claims, userId: String(partner._id), sub: String(partner._id) };
};
