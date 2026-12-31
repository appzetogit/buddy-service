import mongoose from 'mongoose';
import { MembershipPlan, UserMembership, MembershipUsage } from './membership.model.js';
import { CHARGE_CATALOG, SERVICES, TIERS, benefitsError, computeWaiver, durationDays, normalizeBenefits } from './membership.catalog.js';
import {
  assertRazorpayAvailableInProduction,
  createRazorpayOrder,
  fetchCapturedPayment,
  getRazorpayInstance,
  getRazorpayKeyId,
  isRazorpayConfigured,
  verifyPaymentSignature,
} from '../../modules/food/orders/helpers/razorpay.helper.js';
import { logger } from '../../utils/logger.js';

const bad = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/* ───────────── plans (admin) ───────────── */

export async function savePlan(body = {}, id = null) {
  const name = String(body.name || '').trim();
  if (!name) throw bad('Plan name is required');
  const tier = TIERS.includes(body.tier) ? body.tier : 'basic';
  const price = round2(body.price);
  if (!(price > 0)) throw bad('Price must be greater than 0');
  const unit = String(body.durationUnit || '');
  const days = durationDays(body.durationValue, unit);
  if (!days) throw bad('Duration must be a whole number of days, weeks or months');
  const benefits = normalizeBenefits(body.benefits);
  if (!SERVICES.some((s) => benefits[s].enabled)) throw bad('Tick at least one charge to make free');
  const mistake = benefitsError(benefits);
  if (mistake) throw bad(mistake);
  const audience = ['selected', 'zones'].includes(body.audience) ? body.audience : 'all';
  const zoneIds = (list) => [...new Set((Array.isArray(list) ? list : []).map(String))].filter((x) => mongoose.isValidObjectId(x)).map(oid);
  const zones = audience === 'zones'
    ? { food: zoneIds(body.zones?.food), quick: zoneIds(body.zones?.quick), taxi: zoneIds(body.zones?.taxi) }
    : { food: [], quick: [], taxi: [] };
  if (audience === 'zones' && !zones.food.length && !zones.quick.length && !zones.taxi.length) throw bad('Pick at least one zone');
  const allowedUserIds = audience === 'selected'
    ? [...new Set((Array.isArray(body.allowedUserIds) ? body.allowedUserIds : []).map(String))].filter((x) => mongoose.isValidObjectId(x)).map(oid)
    : [];
  if (audience === 'selected' && !allowedUserIds.length) throw bad('Pick at least one customer for a selected-customers plan');

  const doc = {
    name, tier, price, description: String(body.description || '').trim(),
    durationValue: Math.floor(Number(body.durationValue)), durationUnit: unit, durationDays: days,
    benefits, audience, allowedUserIds, zones, isActive: body.isActive !== false, sortOrder: Number(body.sortOrder) || 0,
  };
  if (!id) return MembershipPlan.create(doc);
  const updated = await MembershipPlan.findByIdAndUpdate(id, { $set: doc }, { new: true });
  if (!updated) throw bad('Plan not found', 404);
  return updated;
}

export async function listZonesAdmin() {
  const [{ FoodZone }, { QuickZone }, { Zone }] = await Promise.all([
    import('../../modules/food/admin/models/zone.model.js'),
    import('../../modules/quick-commerce/models/quick_zone.model.js'),
    import('../../modules/taxi/driver/models/Zone.js'),
  ]);
  const shape = (rows) => rows.map((z) => ({ id: String(z._id), name: z.name || z.zoneName || z.zone_name || 'Zone' })).sort((a, b) => a.name.localeCompare(b.name));
  const [food, quick, taxi] = await Promise.all([
    FoodZone.find({}).select('name zoneName').lean(),
    QuickZone.find({}).select('name zoneName').lean(),
    Zone.find({}).select('name').lean(),
  ]);
  return { food: shape(food), quick: shape(quick), taxi: shape(taxi) };
}

export async function listPlansAdmin() {
  const [plans, counts] = await Promise.all([
    MembershipPlan.find({}).sort({ sortOrder: 1, price: 1 }).lean(),
    UserMembership.aggregate([
      { $match: { status: { $in: ['active', 'expired'] } } },
      { $group: { _id: '$planId', sold: { $sum: 1 }, active: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $gt: ['$expiresAt', new Date()] }] }, 1, 0] } }, revenue: { $sum: '$payment.amount' } } },
    ]),
  ]);
  const byPlan = new Map(counts.map((c) => [String(c._id), c]));
  return plans.map((p) => ({ ...p, sold: byPlan.get(String(p._id))?.sold || 0, activeNow: byPlan.get(String(p._id))?.active || 0, revenue: byPlan.get(String(p._id))?.revenue || 0 }));
}

export async function deletePlan(id) {
  // Plans already bought are kept (they hold their own copy); only stop selling this one.
  const sold = await UserMembership.countDocuments({ planId: id, status: { $in: ['active', 'expired'] } });
  if (sold) {
    await MembershipPlan.updateOne({ _id: id }, { $set: { isActive: false } });
    return { deleted: false, deactivated: true };
  }
  await MembershipPlan.deleteOne({ _id: id });
  return { deleted: true };
}

/* ───────────── customer ───────────── */

export async function getActiveMembership(userId) {
  if (!mongoose.isValidObjectId(String(userId || ''))) return null;
  const now = new Date();
  await UserMembership.updateMany({ userId: oid(userId), status: 'active', expiresAt: { $lte: now } }, { $set: { status: 'expired' } });
  return UserMembership.findOne({ userId: oid(userId), status: 'active', expiresAt: { $gt: now } }).lean();
}

/** True when the customer lives in any zone the plan was limited to (saved address or last location inside the area). */
async function userInPlanZones(userId, zones = {}) {
  const [{ FoodZone }, { QuickZone }, { Zone }, { FoodUser }] = await Promise.all([
    import('../../modules/food/admin/models/zone.model.js'),
    import('../../modules/quick-commerce/models/quick_zone.model.js'),
    import('../../modules/taxi/driver/models/Zone.js'),
    import('../users/user.model.js'),
  ]);
  const { userInZoneFilter } = await import('../../utils/userZoneFilter.js');
  const lists = [[FoodZone, zones.food, 'coordinates'], [QuickZone, zones.quick, 'coordinates'], [Zone, zones.taxi, 'geometry']];
  const filters = [];
  for (const [Model, ids, field] of lists) {
    if (!ids?.length) continue;
    const docs = await Model.find({ _id: { $in: ids } }).select(field).lean();
    docs.forEach((z) => filters.push(userInZoneFilter(z)));
  }
  if (!filters.length) return false;
  return Boolean(await FoodUser.exists({ _id: oid(userId), $or: filters }));
}

async function canSeePlan(plan, userId) {
  if (plan.audience === 'selected') return (plan.allowedUserIds || []).some((id) => String(id) === String(userId));
  if (plan.audience === 'zones') return userInZoneFilterSafe(userId, plan.zones);
  return true;
}
const userInZoneFilterSafe = (userId, zones) => userInPlanZones(userId, zones).catch(() => false);

export async function listPlansForUser(userId) {
  const plans = await MembershipPlan.find({ isActive: true }).sort({ sortOrder: 1, price: 1 }).lean();
  const visible = [];
  for (const p of plans) if (await canSeePlan(p, userId)) visible.push(p);
  return visible.map(({ allowedUserIds, zones, ...rest }) => rest);
}

const remainingOf = (m) => Object.fromEntries(SERVICES.map((s) => {
  const max = Number(m.plan?.benefits?.[s]?.maxOrders) || 0;
  return [s, max > 0 ? Math.max(0, max - (Number(m.usage?.[s]) || 0)) : null];
}));

export async function getMyMembership(userId) {
  const active = await getActiveMembership(userId);
  const [history, logs] = await Promise.all([
    UserMembership.find({ userId: oid(userId), status: { $in: ['active', 'expired'] } }).sort({ createdAt: -1 }).limit(20).lean(),
    MembershipUsage.find({ userId: oid(userId) }).sort({ createdAt: -1 }).limit(100).lean(),
  ]);
  return {
    active: active ? { ...active, remaining: remainingOf(active) } : null,
    history,
    usageLogs: logs,
    catalog: CHARGE_CATALOG,
  };
}

export async function createPurchase(userId, planId) {
  if (!mongoose.isValidObjectId(String(planId || ''))) throw bad('Invalid plan');
  const plan = await MembershipPlan.findOne({ _id: planId, isActive: true }).lean();
  if (!plan || !(await canSeePlan(plan, userId))) throw bad('This plan is not available', 404);
  if (await getActiveMembership(userId)) throw bad('You already have an active membership. Buy again after it ends.', 409);

  const amountPaise = Math.round(plan.price * 100);
  let rz;
  if (!isRazorpayConfigured()) {
    assertRazorpayAvailableInProduction();
    rz = { key: getRazorpayKeyId() || 'rzp_test_dummy', orderId: `order_dev_${Date.now()}`, amount: amountPaise, currency: 'INR' };
  } else {
    const order = await createRazorpayOrder(amountPaise, 'INR', `member_${String(userId).slice(-8)}_${Date.now()}`, { userId: String(userId), purpose: 'membership', planId: String(plan._id) });
    rz = { key: getRazorpayKeyId(), orderId: String(order.id), amount: Number(order.amount) || amountPaise, currency: order.currency || 'INR' };
  }
  const pending = await UserMembership.create({
    userId: oid(userId), planId: plan._id,
    plan: { name: plan.name, tier: plan.tier, price: plan.price, durationDays: plan.durationDays, benefits: plan.benefits },
    status: 'pending_payment', payment: { amount: plan.price, razorpayOrderId: rz.orderId },
  });
  return { membershipId: String(pending._id), razorpay: rz };
}

export async function verifyPurchase(userId, payload = {}) {
  const orderId = String(payload.razorpayOrderId || '').trim();
  const paymentId = String(payload.razorpayPaymentId || '').trim();
  const signature = String(payload.razorpaySignature || '').trim();
  if (!orderId || !paymentId) throw bad('Payment details are missing');

  const pending = await UserMembership.findOne({ userId: oid(userId), 'payment.razorpayOrderId': orderId });
  if (!pending) throw bad('Purchase not found', 404);
  if (pending.status === 'active') return getMyMembership(userId); // already done (double tap / webhook)
  if (pending.status !== 'pending_payment') throw bad('This purchase can no longer be completed');

  let paid = pending.payment.amount;
  if (isRazorpayConfigured()) {
    if (!signature || !verifyPaymentSignature(orderId, paymentId, signature)) throw bad('Payment verification failed');
    try {
      const payment = await fetchCapturedPayment(paymentId, orderId);
      const rzOrder = await getRazorpayInstance().orders.fetch(orderId);
      if (String(rzOrder?.notes?.userId || '') !== String(userId)) throw new Error('This payment belongs to another account');
      paid = round2(Number(payment.amount) / 100);
    } catch (err) {
      throw bad(err?.message || 'Payment verification failed');
    }
    if (Math.abs(paid - pending.payment.amount) > 0.5) throw bad('Paid amount does not match the plan price');
  } else {
    assertRazorpayAvailableInProduction();
  }

  const now = new Date();
  const activated = await UserMembership.findOneAndUpdate(
    { _id: pending._id, status: 'pending_payment' },
    { $set: {
      status: 'active', startsAt: now, expiresAt: new Date(now.getTime() + pending.plan.durationDays * 86400000),
      'payment.razorpayPaymentId': paymentId, 'payment.paidAt': now, 'payment.amount': paid,
    } },
    { new: true },
  );
  if (activated) await creditAdminWallet(activated).catch((err) => logger.warn(`[Membership] admin wallet credit failed: ${err.message}`));
  return getMyMembership(userId);
}

async function creditAdminWallet(m) {
  const { recordTransaction } = await import('../payments/transaction.service.js');
  await recordTransaction({
    entityType: 'admin', entityId: 'platform', type: 'credit', amount: m.payment.amount, category: 'other',
    description: `Membership purchase: ${m.plan.name}`, module: 'membership',
    metadata: { source: 'membership_purchase', membershipId: String(m._id), userId: String(m.userId), razorpayPaymentId: m.payment.razorpayPaymentId },
  });
}

/* ───────────── use at checkout ───────────── */

/** Used by Food / QC / Taxi pricing. Returns null when the customer has no membership for that service. */
export async function previewWaiver(userId, service, charges, context = {}) {
  try {
    const m = await getActiveMembership(userId);
    if (!m) return null;
    const w = computeWaiver({ benefits: m.plan?.benefits, usage: m.usage }, service, charges, context);
    return { membershipId: String(m._id), planName: m.plan?.name, tier: m.plan?.tier, ...w };
  } catch (err) {
    logger.warn(`[Membership] preview failed, billing continues without it: ${err.message}`);
    return null;
  }
}

/** Counts one use after the order really exists. Safe to call twice for the same order. */
export async function recordUsage({ userId, membershipId, service, refType, refId, refLabel = '', waived = {} }) {
  const total = round2(Object.values(waived).reduce((a, b) => a + (Number(b) || 0), 0));
  if (!(total > 0)) return null; // nothing was made free, so no free order is used up
  const m = await UserMembership.findOne({ _id: membershipId, userId: oid(userId), status: 'active', expiresAt: { $gt: new Date() } }).lean();
  if (!m) return null;
  try {
    await MembershipUsage.create({ userId: oid(userId), membershipId: m._id, service, refType, refId: String(refId), refLabel, waived, totalSaved: total });
  } catch (err) {
    if (err?.code === 11000) return null; // already counted
    throw err;
  }
  const max = Number(m.plan?.benefits?.[service]?.maxOrders) || 0;
  const guard = { _id: m._id, status: 'active', expiresAt: { $gt: new Date() }, ...(max > 0 ? { [`usage.${service}`]: { $lt: max } } : {}) };
  const ok = await UserMembership.updateOne(guard, { $inc: { [`usage.${service}`]: 1, [`savings.${service}`]: total } });
  if (!ok.modifiedCount) {
    // Limit hit by a parallel order: this one is billed normally next time; keep the log honest.
    await MembershipUsage.deleteOne({ refType, refId: String(refId) });
    return null;
  }
  return { totalSaved: total };
}

/** Gives the use back when the order is cancelled before it is delivered. Idempotent. */
export async function revertUsage(refType, refId) {
  const log = await MembershipUsage.findOneAndUpdate(
    { refType, refId: String(refId), status: 'used' },
    { $set: { status: 'reverted', revertedAt: new Date() } },
    { new: true },
  );
  if (!log) return false;
  await UserMembership.updateOne(
    { _id: log.membershipId },
    { $inc: { [`usage.${log.service}`]: -1, [`savings.${log.service}`]: -log.totalSaved } },
  );
  return true;
}

/* ───────────── admin views ───────────── */

export async function listMembershipsAdmin({ status = '', q = '', page = 1, limit = 25 } = {}) {
  const filter = { status: status ? status : { $ne: 'pending_payment' } };
  if (q) {
    const { FoodUser } = await import('../users/user.model.js');
    const rx = new RegExp(String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const users = await FoodUser.find({ $or: [{ name: rx }, { phone: rx }, { email: rx }] }).select('_id').limit(200).lean();
    filter.userId = { $in: users.map((u) => u._id) };
  }
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(100, Math.max(1, Number(limit) || 25));
  const [rows, total] = await Promise.all([
    UserMembership.find(filter).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l).lean(),
    UserMembership.countDocuments(filter),
  ]);
  const { FoodUser } = await import('../users/user.model.js');
  const users = await FoodUser.find({ _id: { $in: rows.map((r) => r.userId) } }).select('name phone email').lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return {
    total, page: p,
    items: rows.map((r) => ({ ...r, user: byId.get(String(r.userId)) || null, remaining: remainingOf(r) })),
  };
}

export async function getMembershipAdmin(id) {
  const m = await UserMembership.findById(id).lean();
  if (!m) throw bad('Membership not found', 404);
  const { FoodUser } = await import('../users/user.model.js');
  const [user, logs] = await Promise.all([
    FoodUser.findById(m.userId).select('name phone email').lean(),
    MembershipUsage.find({ membershipId: m._id }).sort({ createdAt: -1 }).limit(300).lean(),
  ]);
  return { ...m, user, remaining: remainingOf(m), usageLogs: logs };
}

/** Dashboard figures for a date range: money received for plans, and charges made free (borne by the platform). */
export async function membershipTotals(range = null) {
  try {
    const within = (path) => {
      const m = {};
      if (range?.start) m.$gte = new Date(range.start);
      if (range?.end) m.$lte = new Date(range.end);
      return Object.keys(m).length ? { [path]: m } : {};
    };
    const [rev, used] = await Promise.all([
      UserMembership.aggregate([{ $match: { status: { $in: ['active', 'expired'] }, ...within('payment.paidAt') } }, { $group: { _id: null, a: { $sum: '$payment.amount' }, n: { $sum: 1 } } }]),
      MembershipUsage.aggregate([{ $match: { status: 'used', ...within('createdAt') } }, { $group: { _id: null, a: { $sum: '$totalSaved' } } }]),
    ]);
    return { revenue: round2(rev[0]?.a || 0), sold: rev[0]?.n || 0, freeGiven: round2(used[0]?.a || 0) };
  } catch (err) {
    logger.warn(`[Membership] dashboard totals failed: ${err.message}`);
    return { revenue: 0, sold: 0, freeGiven: 0 };
  }
}

export async function statsAdmin() {
  const paid = { status: { $in: ['active', 'expired'] } };
  const [rev, activeCount, saved] = await Promise.all([
    UserMembership.aggregate([{ $match: paid }, { $group: { _id: null, revenue: { $sum: '$payment.amount' }, count: { $sum: 1 } } }]),
    UserMembership.countDocuments({ status: 'active', expiresAt: { $gt: new Date() } }),
    MembershipUsage.aggregate([{ $match: { status: 'used' } }, { $group: { _id: '$service', saved: { $sum: '$totalSaved' }, orders: { $sum: 1 } } }]),
  ]);
  const byService = Object.fromEntries(saved.map((s) => [s._id, { saved: round2(s.saved), orders: s.orders }]));
  const absorbed = round2(saved.reduce((a, s) => a + s.saved, 0));
  const revenue = round2(rev[0]?.revenue || 0);
  return { revenue, sold: rev[0]?.count || 0, activeMembers: activeCount, absorbedByPlatform: absorbed, net: round2(revenue - absorbed), byService };
}
