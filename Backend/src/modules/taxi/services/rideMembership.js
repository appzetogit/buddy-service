import { Ride } from '../user/models/Ride.js';
import { previewWaiver, recordUsage } from '../../../core/membership/membership.service.js';

const serviceOf = (ride) => (ride.serviceType === 'parcel' ? 'parcel' : 'taxi');

/**
 * Membership on a Taxi ride / parcel. The fare comes from the app and feeds bidding, COD advance and
 * driver pay, so it is left alone: the fees the plan makes free, and its
 * cashback on the booked fare, go to the customer's wallet when the trip completes (creditRideMembership), and the platform bears it. Never blocks a booking.
 */
export async function applyRideMembership(ride, extra = {}) {
  try {
    const fee = Number(ride?.pricingSnapshot?.rider_platform_fee) || 0;
    const multiPickup = Number(extra.multiPickup) || 0;
    if (!ride?.userId) return;
    // Cashback counts on the trip itself: fees that can be returned on their own are left out.
    const fareDiscount = Math.max(0, (Number(ride.fare) || 0) - fee - multiPickup);
    const service = serviceOf(ride);
    const m = await previewWaiver(ride.userId, service, { platformFee: fee, multiPickup, fareDiscount });
    if (!m?.total) return;
    const used = await recordUsage({
      userId: ride.userId, membershipId: m.membershipId, service,
      refType: service === 'parcel' ? 'taxi_parcel' : 'taxi_ride', refId: String(ride._id),
      refLabel: `${service === 'parcel' ? 'Parcel' : 'Ride'} ...${String(ride._id).slice(-6)}`, waived: m.waived,
    });
    if (!used) return;
    const membership = { membershipId: m.membershipId, planName: m.planName, tier: m.tier, waived: m.waived, total: m.total, creditedAt: null };
    await Ride.updateOne({ _id: ride._id }, { $set: { membership } });
    ride.membership = membership;
  } catch (err) {
    console.error('Ride membership not applied', err?.message || err);
  }
}

/** On completion: return the waived fees and the cashback to the customer's wallet (once). */
export async function creditRideMembership(ride) {
  const total = Number(ride?.membership?.total) || 0;
  if (!total || ride.membership.creditedAt) return;
  const claimed = await Ride.updateOne(
    { _id: ride._id, 'membership.creditedAt': null },
    { $set: { 'membership.creditedAt': new Date() } },
  );
  if (!claimed.modifiedCount) return;
  try {
    const { applyUserWalletAdjustment } = await import('./dispatchService.js');
    await applyUserWalletAdjustment({
      userId: ride.userId, amount: total, kind: 'credit',
      title: `Membership benefit (${serviceOf(ride)} ${String(ride._id).slice(-6)})`,
      referenceKey: `membership:ride:${String(ride._id)}`, walletField: 'balance', provider: 'membership_benefit',
    });
  } catch (err) {
    await Ride.updateOne({ _id: ride._id }, { $set: { 'membership.creditedAt': null } }); // retried on next completion event
    console.error('Membership wallet credit failed', err?.message || err);
  }
}
