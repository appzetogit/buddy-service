import mongoose from 'mongoose';
import { FoodOrder } from '../../orders/models/order.model.js';
import { FoodTransaction } from '../../orders/models/foodTransaction.model.js';
import { FoodItem } from '../../admin/models/food.model.js';
import { FoodRestaurant } from '../models/restaurant.model.js';
import { buildDashboardStats } from '../../../common/dashboard/dashboardStats.js';

/** Same orders the restaurant sees in its own order history; earning = its payout, never the customer's total. */
export async function getRestaurantDashboard(restaurantId, query = {}) {
    const rid = new mongoose.Types.ObjectId(restaurantId);
    const [orders, transactions, foods, restaurant] = await Promise.all([
        FoodOrder.find({
            $and: [
                { $or: [{ restaurantId: rid }, { 'pickups.restaurantId': rid }] },
                { 'dispatch.status': { $in: ['accepted', 'not_required'] } },
                {
                    $or: [
                        { 'payment.method': { $in: ['cash', 'wallet'] } },
                        { 'payment.status': { $in: ['paid', 'authorized', 'captured', 'settled', 'refunded', 'cod_pending'] } },
                    ],
                },
            ],
        })
            .select('order_id orderId createdAt orderStatus items restaurantSettlement restaurantId userId payment.method')
            .lean(),
        FoodTransaction.find({ restaurantId: rid }).select('orderId amounts.restaurantShare amounts.restaurantCommission').lean(),
        FoodItem.find({ restaurantId: rid }).select('isAvailable approvalStatus').lean(),
        FoodRestaurant.findById(rid).select('rating totalRatings').lean(),
    ]);
    const txByOrder = new Map(transactions.map((t) => [String(t.orderId), t.amounts || {}]));
    const rows = orders.map((o) => {
        const share = (o.restaurantSettlement || []).find((s) => String(s.restaurantId) === String(rid));
        const tx = txByOrder.get(String(o._id)) || {};
        return {
            id: o.order_id || o.orderId || String(o._id),
            createdAt: o.createdAt,
            status: o.orderStatus,
            earning: share ? share.restaurantPayout : tx.restaurantShare,
            commission: share ? share.commission : tx.restaurantCommission,
            customer: String(o.userId || ''),
            cash: o.payment?.method === 'cash',
            items: (o.items || [])
                .filter((it) => !it.restaurantId || String(it.restaurantId) === String(rid))
                .map((it) => ({ name: it.name, qty: it.quantity })),
        };
    });
    const approved = foods.filter((f) => !f.approvalStatus || f.approvalStatus === 'approved');
    return {
        ...buildDashboardStats(rows, new Date(), query),
        menu: {
            total: foods.length,
            available: approved.filter((f) => f.isAvailable !== false).length,
            unavailable: approved.filter((f) => f.isAvailable === false).length,
            pending: foods.filter((f) => f.approvalStatus === 'pending').length,
        },
        rating: { average: Number(restaurant?.rating) || 0, count: Number(restaurant?.totalRatings) || 0 },
    };
}
