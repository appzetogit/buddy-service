import mongoose from 'mongoose';
import { MembershipPlan, UserMembership, MembershipUsage } from './membership.model.js';
import { CHARGE_CATALOG, SERVICES, TIERS, computeWaiver, durationDays, normalizeBenefits } from './membership.catalog.js';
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
  const audience = body.audience === 'selected' ? 'selected' : 'all';
  const allowedUserIds = audience === 'selected'
    ? [...new Set((Array.isArray(body.allowedUserIds) ? body.allowedUserIds : []).map(String))].filter((x) => mongoose.isValidObjectId(x)).map(oid)
    : [];
  if (audience === 'selected' && !allowedUserIds.length) throw bad('Pick at least one customer for a selected-customers plan');

  const doc = {
    name, tier, price, description: String(body.description || '').trim(),
    durationValue: Math.floor(Number(body.durationValue)), durationUnit: unit, durationDays: days,
    benefits, audience, allowedUserIds, isActive: body.isActive !== false, sortOrder: Number(body.sortOrder) || 0,
  };
  if (!id) return MembershipPlan.create(doc);
  const updated = await MembershipPlan.findByIdAndUpdate(id, { $set: doc }, { new: true });
  if (!updated) throw bad('Plan not found', 404);
  return updated;
}

export const listPlansAdmin = () => MembershipPlan.find({}).sort({ sortOrder: 1, price: 1 }).lean();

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

export async function listPlansForUser(userId) {
  const plans = await MembershipPlan.find({
    isActive: true,
    $or: [{ audience: 'all' }, { audience: 'selected', allowedUserIds: oid(userId) }],
  }).sort({ sortOrder: 1, price: 1 }).select('-allowedUserIds').lean();
  return plans;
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
  const plan = await MembershipPlan.findOne({
    _id: planId, isActive: true,
    $or: [{ audience: 'all' }, { audience: 'selected', allowedUserIds: oid(userId) }],
  }).lean();
  if (!plan) throw bad('This plan is not available', 404);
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
export async function previewWaiver(userId, service, charges) {
  try {
    const m = await getActiveMembership(userId);
    if (!m) return null;
    const w = computeWaiver({ benefits: m.plan?.benefits, usage: m.usage }, service, charges);
    if (!w.total) return { membershipId: String(m._id), planName: m.plan?.name, tier: m.plan?.tier, ...w };
    return { membershipId: String(m._id), planName: m.plan?.name, tier: m.plan?.tier, ...w };
  } catch (err) {
    logger.warn(`[Membership] preview failed, billing continues without it: ${err.message}`);
    return null;
  }
}

/** Counts one use after the order really exists. Safe to call twice for the same order. */
export async function recordUsage({ userId, membershipId, service, refType, refId, refLabel = '', waived = {} }) {
  const total = round2(Object.values(waived).reduce((a, b) => a + (Number(b) || 0), 0));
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
