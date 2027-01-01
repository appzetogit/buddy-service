import mongoose from 'mongoose';
import { Seller } from '../models/seller.model.js';
import { SellerOrder } from '../models/sellerOrder.model.js';
import { SellerProduct } from '../models/sellerProduct.model.js';
import { AccountDeletion } from '../../../food/admin/models/accountDeletion.model.js';
import { FoodRefreshToken } from '../../../../core/refreshTokens/refreshToken.model.js';
import { assertCanDeleteAccount, announceAccountDeleted } from '../../../../core/accountDeletion/accountDeletion.guard.js';
import { computeSellerSettledWithdrawBalance } from '../../services/sellerLedger.service.js';
import { invalidateCache } from '../../../../middleware/cache.js';
import { logger } from '../../../../utils/logger.js';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** What the admin sees on the Deleted Accounts page (orders and money history stay in their own tables). */
async function recordDeletion(store, { source, reason }) {
  try {
    const sellerId = new mongoose.Types.ObjectId(String(store._id));
    const [orders, balance] = await Promise.all([
      SellerOrder.aggregate([
        { $match: { sellerId } },
        { $group: { _id: null, count: { $sum: 1 }, total: { $sum: { $ifNull: ['$totalAmount', { $ifNull: ['$pricing.total', 0] }] } } } },
      ]),
      computeSellerSettledWithdrawBalance(sellerId).catch(() => null),
    ]);
    await AccountDeletion.create({
      accountType: 'SELLER',
      originalId: store._id,
      phone: store.phone || '',
      name: store.name || store.shopName || 'Unknown',
      email: store.email || '',
      financialSnapshot: {
        totalOrderAmount: orders[0]?.total || 0,
        walletBalance: balance?.available || 0,
        pendingWithdrawals: balance?.pendingPayouts || 0,
      },
      orderCount: orders[0]?.count || 0,
      source,
      reason,
      details: { shopName: store.shopName || '' },
    });
  } catch (err) {
    logger.warn(`Seller delete: could not write the deletion record: ${err?.message || err}`);
  }
}

/**
 * Soft delete, by the seller or by an admin. A main store takes its outlets with it (they have no login of their own).
 * Nothing changes when any of these stores still has a running order.
 */
export async function deleteSellerAccount(sellerId, { source = 'self', reason = '' } = {}) {
  const seller = mongoose.isValidObjectId(sellerId) ? await Seller.findById(sellerId) : null;
  if (!seller) throw fail(404, 'Seller profile not found');
  if (seller.isDeleted === true || seller.accountStatus === 'deleted') throw fail(409, 'This account is already deleted');

  const outlets = seller.parentSellerId ? [] : await Seller.find({ parentSellerId: seller._id, accountStatus: { $ne: 'deleted' } });
  const stores = [...outlets, seller]; // the main store last: a failure half way can simply be retried
  for (const store of stores) await assertCanDeleteAccount('SELLER', store._id);

  for (const store of stores) {
    await recordDeletion(store, { source, reason });
    // Login is refused for a deleted seller (see the login check on accountStatus).
    store.isDeleted = true;
    store.accountStatus = 'deleted';
    store.isActive = false;
    await store.save({ validateModifiedOnly: true });
    // Their products disappear from the customer app at once (kept in the database for order history).
    await SellerProduct.updateMany({ sellerId: store._id }, { $set: { status: 'inactive', isActive: false } });
    await FoodRefreshToken.deleteMany({ userId: store._id });
  }
  // cache clearing must never block a deletion
  await Promise.all(['*quick*', '*product*', '*catalog*', '*home*'].map((p) => invalidateCache(p).catch(() => {})));

  void announceAccountDeleted({ type: 'SELLER', name: seller.shopName || seller.name, phone: seller.phone, reason, source });
  return { outletsDeleted: outlets.length };
}
