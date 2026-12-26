import mongoose from 'mongoose';
import { FoodOrder } from '../../orders/models/order.model.js';
import { getOutletIds } from '../services/outlets.service.js';

/**
 * Owners see all outlets' orders in one list. When they act on an order that belongs to a sibling
 * outlet, run the request as that outlet so the existing ownership checks keep working unchanged.
 */
export async function outletOrderScope(req, res, next) {
  try {
    const raw = String(req.params.orderId || '');
    const active = String(req.user?.userId || '');
    if (!raw || !active) return next();
    const or = [{ orderId: raw }, { order_id: raw }];
    if (mongoose.Types.ObjectId.isValid(raw)) or.push({ _id: raw });
    const order = await FoodOrder.findOne({ $or: or }).select('restaurantId pickups.restaurantId').lean();
    if (!order) return next();
    const orderOutlets = [String(order.restaurantId || ''), ...(order.pickups || []).map((p) => String(p.restaurantId || ''))].filter(Boolean);
    if (orderOutlets.includes(active)) return next();
    const mine = await getOutletIds(active);
    const hit = orderOutlets.find((id) => mine.includes(id));
    if (hit) req.user = { ...req.user, userId: hit };
    return next();
  } catch {
    return next();
  }
}
