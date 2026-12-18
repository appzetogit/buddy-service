import mongoose from 'mongoose';
import { Seller } from '../seller/models/seller.model.js';
import { SellerProduct } from '../seller/models/sellerProduct.model.js';
import { SellerOrder } from '../seller/models/sellerOrder.model.js';
import { SellerTransaction } from '../seller/models/sellerTransaction.model.js';
import { QuickReview } from '../models/review.model.js';

const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const total = (list, pick) => money(list.reduce((s, x) => s + (Number(pick(x)) || 0), 0));

/** An order cancelled before it reached the seller has no seller order; it is still an order of theirs. */
export function withUnseenCancelled(sellerOrders, parentOrders) {
  const seen = new Set(sellerOrders.map((o) => o.orderId));
  return [...sellerOrders, ...parentOrders
    .filter((p) => !seen.has(p.orderId) && String(p.orderStatus || '').startsWith('cancelled'))
    .map((p) => ({ orderId: p.orderId, status: 'cancelled', createdAt: p.createdAt }))];
}

/** Order, money and customer numbers of one seller. Pure, so it can be tested without a database. */
export function summarizeSellerOrders(orders, now = new Date()) {
  const delivered = orders.filter((o) => o.status === 'delivered');
  const cancelled = orders.filter((o) => o.status === 'cancelled');
  const when = (o) => new Date(o.deliveredAt || o.createdAt);
  const inYear = delivered.filter((o) => when(o).getFullYear() === now.getFullYear());
  const inMonth = inYear.filter((o) => when(o).getMonth() === now.getMonth());
  const perCustomer = new Map();
  orders.forEach((o) => {
    const key = o.customer?.phone || o.customer?.name;
    if (key) perCustomer.set(key, (perCustomer.get(key) || 0) + 1);
  });
  const orderValue = total(delivered, (o) => o.pricing?.subtotal);
  const share = (list) => total(list, (o) => o.pricing?.receivable);
  return {
    totalOrders: orders.length,
    completedOrders: delivered.length,
    cancelledOrders: cancelled.length,
    activeOrders: orders.length - delivered.length - cancelled.length,
    completionRate: orders.length ? money((delivered.length / orders.length) * 100) : 0,
    cancellationRate: orders.length ? money((cancelled.length / orders.length) * 100) : 0,
    orderValue,
    averageOrderValue: delivered.length ? money(orderValue / delivered.length) : 0,
    commission: total(delivered, (o) => o.pricing?.commission),
    couponDiscount: total(delivered, (o) => o.pricing?.couponDiscount),
    packingFee: total(delivered, (o) => o.pricing?.packingFee),
    sellerEarning: share(delivered),
    monthlyEarning: share(inMonth),
    monthlyOrders: inMonth.length,
    yearlyEarning: share(inYear),
    yearlyOrders: inYear.length,
    totalCustomers: perCustomer.size,
    repeatCustomers: [...perCustomer.values()].filter((n) => n > 1).length,
  };
}

export async function getSellerPosAnalytics(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: 'Invalid seller id' });
    const sellerId = new mongoose.Types.ObjectId(id);
    const seller = await Seller.findById(sellerId).lean();
    if (!seller) return res.status(404).json({ success: false, message: 'Seller not found' });

    const anyId = { $in: [sellerId, String(sellerId)] };
    const [sellerOrders, parentOrders, products, withdrawals] = await Promise.all([
      SellerOrder.find({ sellerId }).select('orderId status pricing payment customer createdAt deliveredAt').sort({ createdAt: -1 }).lean(),
      mongoose.connection.collection('quick_orders')
        .find({ $or: [{ 'items.sellerId': anyId }, { 'items.sourceId': anyId }] }, { projection: { orderId: 1, orderStatus: 1, createdAt: 1 } })
        .toArray(),
      SellerProduct.find({ sellerId }).select('_id status isActive stock variants.stock').lean(),
      SellerTransaction.find({ sellerId, type: 'Withdrawal', status: { $ne: 'Rejected' } }).select('amount status').lean(),
    ]);
    const reviews = products.length
      ? await QuickReview.find({ productId: { $in: products.map((p) => p._id) }, status: 'approved' }).select('rating').lean()
      : [];

    const stockOf = (p) => (p.variants?.length ? p.variants.reduce((s, v) => s + (Number(v.stock) || 0), 0) : Number(p.stock) || 0);
    const withdrawn = (status) => money(Math.abs(total(withdrawals.filter((w) => status.includes(w.status)), (w) => w.amount)));

    return res.json({
      success: true,
      result: {
        seller: {
          id: String(seller._id),
          shopName: seller.shopName || '',
          ownerName: seller.name || '',
          phone: seller.phone || '',
          email: seller.email || '',
          businessType: seller.shopInfo?.businessType || '',
          address: seller.location?.formattedAddress || seller.location?.address || seller.address || '',
          approvalStatus: seller.approvalStatus || '',
          joinDate: seller.createdAt,
        },
        orders: summarizeSellerOrders(withUnseenCancelled(sellerOrders, parentOrders)),
        products: {
          total: products.length,
          active: products.filter((p) => p.status === 'active' && p.isActive !== false).length,
          outOfStock: products.filter((p) => stockOf(p) <= 0).length,
        },
        rating: { average: reviews.length ? money(total(reviews, (r) => r.rating) / reviews.length) : 0, count: reviews.length },
        withdrawals: { paid: withdrawn(['Settled']), pending: withdrawn(['Pending', 'Processing']) },
        payments: sellerOrders.filter((o) => o.status === 'delivered').slice(0, 100).map((o) => ({
          orderId: o.orderId,
          date: o.deliveredAt || o.createdAt,
          method: o.payment?.method || '',
          orderValue: money(o.pricing?.subtotal),
          commission: money(o.pricing?.commission),
          sellerShare: money(o.pricing?.receivable),
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
}
