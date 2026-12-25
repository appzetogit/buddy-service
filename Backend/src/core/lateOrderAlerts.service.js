import { FoodOrder } from '../modules/food/orders/models/order.model.js';
import { QuickOrder } from '../modules/quick-commerce/models/order.model.js';
import { Ride } from '../modules/taxi/user/models/Ride.js';
import { notifyOwnersSafely } from '../modules/food/orders/services/order.helpers.js';
import { logger } from '../utils/logger.js';

const MIN = 60 * 1000;
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
// shortcut: limits come from env (not an admin screen); move to an admin setting if they need to change often.
export const LATE_LIMITS = {
  graceMin: num(process.env.LATE_ORDER_GRACE_MINUTES, 15), // after the promised delivery time (Food / QC)
  taxiSearchingMin: num(process.env.LATE_RIDE_SEARCHING_MINUTES, 10), // no driver yet
  taxiAcceptedMin: num(process.env.LATE_RIDE_ACCEPTED_MINUTES, 45), // driver accepted, trip not started
  taxiOngoingMin: num(process.env.LATE_RIDE_ONGOING_MINUTES, 240), // trip started, not completed
};
const SWEEP_MS = 2 * MIN;
const LOOKBACK_MS = 6 * 60 * MIN; // never alert on very old leftovers
const BATCH = 100;

const FOOD_ACTIVE = ['created', 'confirmed', 'preparing', 'ready_for_pickup', 'reached_pickup', 'picked_up', 'reached_drop'];
const QC_ACTIVE = ['placed', 'created', 'confirmed', 'preparing', 'ready_for_pickup', 'picked_up'];
const ADMIN = { ownerType: 'ADMIN', ownerId: 'GLOBAL' };

/** Minutes the order is past its promised time, or <=0 when still on time. Pure, so it is easy to test. */
export function minutesLate(order, now = Date.now(), graceMin = LATE_LIMITS.graceMin) {
  const start = [order.scheduledAt, order.activatedAt, order.createdAt]
    .map((d) => (d ? new Date(d).getTime() : 0))
    .reduce((a, b) => Math.max(a, b), 0);
  if (!start) return 0;
  const promised = num(order.estimatedTime, 30);
  return Math.floor((now - start) / MIN - promised - graceMin);
}

/** Taxi: how long a ride has sat in its current stage vs the limit for that stage. */
export function rideLateInfo(ride, now = Date.now(), limits = LATE_LIMITS) {
  const since = (d) => (d ? Math.floor((now - new Date(d).getTime()) / MIN) : 0);
  if (ride.status === 'searching') {
    const base = ride.scheduledAt ? new Date(ride.scheduledAt) : ride.createdAt;
    const m = since(base);
    return m > limits.taxiSearchingMin ? { stage: 'no driver found yet', minutes: m } : null;
  }
  if (ride.status === 'accepted') {
    const m = since(ride.acceptedAt || ride.createdAt);
    return m > limits.taxiAcceptedMin ? { stage: 'driver accepted but trip not started', minutes: m } : null;
  }
  if (ride.status === 'ongoing') {
    const m = since(ride.startedAt || ride.acceptedAt || ride.createdAt);
    return m > limits.taxiOngoingMin ? { stage: 'trip not completed', minutes: m } : null;
  }
  return null;
}

// Only the instance that wins this write sends, so pm2 cluster copies never double-alert.
const claim = async (Model, id) =>
  (await Model.updateOne({ _id: id, lateAlertedAt: null }, { $set: { lateAlertedAt: new Date() } })).modifiedCount === 1;

async function sweepFood(now) {
  const orders = await FoodOrder.find({
    orderStatus: { $in: FOOD_ACTIVE },
    lateAlertedAt: null,
    createdAt: { $gt: new Date(now - LOOKBACK_MS), $lt: new Date(now - LATE_LIMITS.graceMin * MIN) },
  }).select('order_id orderStatus restaurantId estimatedTime scheduledAt createdAt').limit(BATCH).lean();
  for (const o of orders) {
    const late = minutesLate(o, now);
    if (late <= 0 || !(await claim(FoodOrder, o._id))) continue;
    const ref = o.order_id || String(o._id);
    const targets = [ADMIN, ...(o.restaurantId ? [{ ownerType: 'RESTAURANT', ownerId: String(o.restaurantId) }] : [])];
    await notifyOwnersSafely(targets, {
      title: 'Late order',
      body: `Food order #${ref} is ${late} min late (status: ${o.orderStatus}). Please check it.`,
      data: { type: 'late_order', service: 'food', orderId: String(o._id) },
    });
  }
  return orders.length;
}

async function sweepQuick(now) {
  const orders = await QuickOrder.find({
    orderStatus: { $in: QC_ACTIVE },
    lateAlertedAt: null,
    createdAt: { $gt: new Date(now - LOOKBACK_MS), $lt: new Date(now - LATE_LIMITS.graceMin * MIN) },
  }).select('orderId orderStatus pickups estimatedTime scheduledAt activatedAt createdAt').limit(BATCH).lean();
  for (const o of orders) {
    const late = minutesLate(o, now);
    if (late <= 0 || !(await claim(QuickOrder, o._id))) continue;
    const sellers = [...new Set((o.pickups || []).map((p) => String(p.restaurantId || '')).filter(Boolean))];
    await notifyOwnersSafely([ADMIN, ...sellers.map((id) => ({ ownerType: 'SELLER', ownerId: id }))], {
      title: 'Late order',
      body: `Marketplace order #${o.orderId} is ${late} min late (status: ${o.orderStatus}). Please check it.`,
      data: { type: 'late_order', service: 'quick-commerce', orderId: String(o._id), link: '/seller/orders' },
    });
  }
  return orders.length;
}

async function sweepTaxi(now) {
  const rides = await Ride.find({
    status: { $in: ['searching', 'accepted', 'ongoing'] },
    lateAlertedAt: null,
    createdAt: { $gt: new Date(now - LOOKBACK_MS) },
  }).select('status scheduledAt createdAt acceptedAt startedAt').limit(BATCH).lean();
  for (const r of rides) {
    const info = rideLateInfo(r, now);
    if (!info || !(await claim(Ride, r._id))) continue;
    await notifyOwnersSafely([ADMIN], {
      title: 'Late ride',
      body: `Taxi ride ...${String(r._id).slice(-6)}: ${info.stage} for ${info.minutes} min. Please check it.`,
      data: { type: 'late_order', service: 'taxi', rideId: String(r._id) },
    });
  }
  return rides.length;
}

export async function sweepLateOrders(now = Date.now()) {
  for (const [name, fn] of [['food', sweepFood], ['quick', sweepQuick], ['taxi', sweepTaxi]]) {
    try { await fn(now); } catch (err) { logger.warn(`[LateOrders] ${name} sweep failed: ${err.message}`); }
  }
}

let timer = null;
export function startLateOrderAlerts() {
  if (timer) return;
  timer = setInterval(() => sweepLateOrders().catch(() => {}), SWEEP_MS);
  timer.unref?.();
}
