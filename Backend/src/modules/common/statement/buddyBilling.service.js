import { restaurantGst, sellerGst } from '../../../utils/feeGst.js';
import mongoose from 'mongoose';
import { FoodOrder } from '../../food/orders/models/order.model.js';
import { FoodTransaction } from '../../food/orders/models/foodTransaction.model.js';
import { FoodRestaurant } from '../../food/restaurant/models/restaurant.model.js';
import { FoodRestaurantWithdrawal } from '../../food/restaurant/models/foodRestaurantWithdrawal.model.js';
import { getBalance } from '../../../core/payments/transaction.service.js';
import { Seller } from '../../quick-commerce/seller/models/seller.model.js';
import { SellerOrder } from '../../quick-commerce/seller/models/sellerOrder.model.js';
import { SellerTransaction } from '../../quick-commerce/seller/models/sellerTransaction.model.js';
import { QuickOrder } from '../../quick-commerce/models/order.model.js';

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

function resolvePeriodRange(query = {}) {
  const period = String(query.period || '30d').trim().toLowerCase();
  const now = new Date();
  let start = null;
  let end = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (query.from) {
    const f = new Date(query.from);
    if (!Number.isNaN(f.getTime())) start = f;
  }
  if (query.to) {
    const t = new Date(query.to);
    if (!Number.isNaN(t.getTime())) {
      end = t;
      end.setHours(23, 59, 59, 999);
    }
  }

  if (!start) {
    if (period === 'today') {
      start = new Date(now);
      start.setHours(0, 0, 0, 0);
    } else if (period === '7d') {
      start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      start.setHours(0, 0, 0, 0);
    } else if (period === 'all') {
      start = null;
    } else {
      start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      start.setHours(0, 0, 0, 0);
    }
  }

  return { period, start, end };
}

function buildShares(grossEarnings, feesTotal, adjustmentsTotal) {
  const g = Math.max(0, round2(grossEarnings));
  const f = Math.max(0, round2(feesTotal));
  const a = Math.max(0, round2(adjustmentsTotal));
  const net = Math.max(0, round2(g - f - a));
  const denom = net + f + a;
  if (denom <= 0) {
    return { netPct: 100, feesPct: 0, adjustmentsPct: 0 };
  }
  const netPct = Math.round((net / denom) * 100);
  const feesPct = Math.round((f / denom) * 100);
  const adjustmentsPct = Math.max(0, 100 - netPct - feesPct);
  return { netPct, feesPct, adjustmentsPct };
}

export async function getRestaurantBuddyBilling(restaurantId, query = {}) {
  const rid = new mongoose.Types.ObjectId(String(restaurantId));
  const { period, start, end } = resolvePeriodRange(query);

  const dateFilter = start ? { $gte: start, $lte: end } : { $lte: end };

  const [restaurant, orders, deductionTxs, walletSnap, withdrawals] = await Promise.all([
    FoodRestaurant.findById(rid).select('restaurantName restaurantCode name').lean(),
    FoodOrder.find({
      $or: [
        { restaurantId: rid },
        { 'restaurantSettlement.restaurantId': rid },
        { 'pickups.restaurantId': rid },
      ],
      orderStatus: 'delivered',
      createdAt: dateFilter,
    })
      .select('pricing restaurantSettlement createdAt')
      .lean(),
    FoodTransaction.find({
      ownerType: 'RESTAURANT',
      ownerId: rid,
      direction: 'DEBIT',
      type: { $in: ['REFUND', 'PENALTY', 'ADJUSTMENT'] },
      createdAt: dateFilter,
    })
      .select('amount type')
      .lean(),
    getBalance('restaurant', String(rid)).catch(() => ({ balance: 0, availableBalance: 0 })),
    FoodRestaurantWithdrawal.find({ restaurantId: rid }).select('amount status').lean(),
  ]);

  let itemSubtotal = 0;
  let packagingFee = 0;
  let vendorDiscounts = 0;
  let gstCollected = 0;
  let commission = 0;

  for (const order of orders) {
    const p = order.pricing || {};
    const settlements = Array.isArray(order.restaurantSettlement) ? order.restaurantSettlement : [];
    const matched = settlements.find((s) => String(s?.restaurantId?._id || s?.restaurantId || '') === String(rid));
    const groups = Array.isArray(p.restaurantGroups) ? p.restaurantGroups : [];
    const group = groups.find((g) => String(g?.restaurantId || '') === String(rid));

    const sub = matched ? Number(matched.foodAmount || 0) : Number(group?.subtotal ?? p.subtotal ?? 0);
    const pack = Number(group?.packagingFee ?? p.restaurantPackagingTotal ?? p.packagingFee ?? 0);
    const disc = String(p.couponCreatedBy || '').toLowerCase() === 'restaurant' ? Number(p.discount || 0) : 0;
    const tax = restaurantGst(p, rid);
    const comm = matched ? Number(matched.commission || 0) : Number(p.restaurantCommission || 0);

    itemSubtotal += sub;
    packagingFee += pack;
    vendorDiscounts += disc;
    gstCollected += tax;
    commission += comm;
  }

  let cancellationsAndReturns = 0;
  let otherAdjustments = 0;
  for (const tx of deductionTxs) {
    const amt = Math.max(0, Number(tx.amount || 0));
    if (tx.type === 'REFUND') cancellationsAndReturns += amt;
    else otherAdjustments += amt;
  }

  const grossEarnings = round2(Math.max(0, itemSubtotal + packagingFee - vendorDiscounts));
  const feesTotal = round2(commission);
  const adjustmentsTotal = round2(cancellationsAndReturns + otherAdjustments);
  const netSettlement = round2(grossEarnings - feesTotal - adjustmentsTotal);
  const commissionRatePct = itemSubtotal > 0 ? round2((commission / itemSubtotal) * 100) : 0;

  let totalWithdrawn = 0;
  let pendingWithdrawals = 0;
  for (const w of withdrawals) {
    const st = String(w.status || '').toLowerCase();
    const amt = Math.max(0, Number(w.amount || 0));
    if (['approved', 'completed', 'paid', 'settled'].includes(st)) totalWithdrawn += amt;
    else if (['pending', 'processing'].includes(st)) pendingWithdrawals += amt;
  }

  return {
    partnerType: 'restaurant',
    partnerName: restaurant?.restaurantName || restaurant?.name || 'Restaurant',
    partnerCode: restaurant?.restaurantCode || String(rid).slice(-6).toUpperCase(),
    period,
    from: start ? start.toISOString() : null,
    to: end.toISOString(),
    ordersCount: orders.length,
    netSettlement,
    grossEarnings,
    totalDeductions: round2(feesTotal + adjustmentsTotal),
    shares: buildShares(grossEarnings, feesTotal, adjustmentsTotal),
    customerPayments: {
      total: grossEarnings,
      itemSubtotal: round2(itemSubtotal),
      packagingFee: round2(packagingFee),
      vendorDiscounts: round2(vendorDiscounts),
      gstCollected: round2(gstCollected),
    },
    platformFees: {
      total: feesTotal,
      commission: round2(commission),
      commissionRatePct,
      paymentCollectionCharges: 0,
    },
    adjustments: {
      total: adjustmentsTotal,
      cancellationsAndReturns: round2(cancellationsAndReturns),
      otherAdjustments: round2(otherAdjustments),
    },
    wallet: {
      availableBalance: round2(walletSnap?.availableBalance ?? walletSnap?.balance ?? 0),
      totalWithdrawn: round2(totalWithdrawn),
      pendingWithdrawals: round2(pendingWithdrawals),
    },
  };
}

export async function getSellerBuddyBilling(sellerId, query = {}) {
  const sid = new mongoose.Types.ObjectId(String(sellerId));
  const { period, start, end } = resolvePeriodRange(query);

  const dateFilter = start ? { $gte: start, $lte: end } : { $lte: end };

  const [seller, orders, allDeliveredOrders, txs, allNonWithdrawDebits, withdrawals] = await Promise.all([
    Seller.findById(sid).select('shopName name sellerCode walletBalance').lean(),
    SellerOrder.find({
      sellerId: sid,
      status: 'delivered',
      createdAt: dateFilter,
    })
      .select('parentOrderId pricing createdAt')
      .lean(),
    period === 'all'
      ? Promise.resolve(null)
      : SellerOrder.find({
          sellerId: sid,
          status: 'delivered',
        })
          .select('parentOrderId pricing')
          .lean(),
    SellerTransaction.find({
      sellerId: sid,
      createdAt: dateFilter,
    })
      .select('type amount category status')
      .lean(),
    period === 'all'
      ? Promise.resolve(null)
      : SellerTransaction.find({
          sellerId: sid,
          amount: { $lt: 0 },
        })
          .select('type amount category')
          .lean(),
    SellerTransaction.find({
      sellerId: sid,
      $or: [{ type: /withdraw|payout/i }, { category: /withdraw|payout/i }],
    })
      .select('amount status')
      .lean(),
  ]);

  const parentIds = orders.map((o) => o.parentOrderId).filter(Boolean);
  const parentOrders = parentIds.length
    ? await QuickOrder.find({ _id: { $in: parentIds } }).select('_id pricing.subtotal pricing.packagingFee pricing.tax pricing.feeGst pricing.packagingGst pricing.sellerGst').lean()
    : [];
  const parentMap = new Map(parentOrders.map((p) => [String(p._id), p]));

  let itemSubtotal = 0;
  let packagingFee = 0;
  let vendorDiscounts = 0;
  let gstCollected = 0;
  let commission = 0;

  for (const order of orders) {
    const p = order.pricing || {};
    const sub = Number(p.subtotal || 0);
    let pack = Number(p.packingFee || 0);
    if (pack <= 0 && order.parentOrderId) {
      const parent = parentMap.get(String(order.parentOrderId));
      const pSub = Number(parent?.pricing?.subtotal || 0);
      const pPack = Number(parent?.pricing?.packagingFee || 0);
      pack = pSub > 0 ? round2((pPack * sub) / pSub) : pPack;
    }
    const disc = Number(p.discount || 0);
    const gst = sellerGst(parentMap.get(String(order.parentOrderId || ''))?.pricing, sid, sub);
    const comm = Number(p.commission || p.platformCommission || 0);

    itemSubtotal += sub;
    packagingFee += pack;
    vendorDiscounts += disc;
    gstCollected += gst;
    commission += comm;
  }

  let cancellationsAndReturns = 0;
  let otherAdjustments = 0;
  for (const tx of txs) {
    const amt = Number(tx.amount || 0);
    const cat = String(tx.category || tx.type || '').toLowerCase();
    if (amt < 0 && !cat.includes('withdraw') && !cat.includes('payout')) {
      if (cat.includes('return') || cat.includes('cancel') || cat.includes('refund')) {
        cancellationsAndReturns += Math.abs(amt);
      } else {
        otherAdjustments += Math.abs(amt);
      }
    }
  }

  const grossEarnings = round2(Math.max(0, itemSubtotal + packagingFee - vendorDiscounts));
  const feesTotal = round2(commission);
  const adjustmentsTotal = round2(cancellationsAndReturns + otherAdjustments);
  const netSettlement = round2(grossEarnings - feesTotal - adjustmentsTotal);
  const commissionRatePct = itemSubtotal > 0 ? round2((commission / itemSubtotal) * 100) : 0;

  let totalWithdrawn = 0;
  let pendingWithdrawals = 0;
  for (const w of withdrawals) {
    const st = String(w.status || '').toLowerCase();
    const amt = Math.max(0, Number(w.amount || 0));
    if (['approved', 'completed', 'paid', 'settled'].includes(st)) totalWithdrawn += amt;
    else if (['pending', 'processing'].includes(st)) pendingWithdrawals += amt;
  }

  let allTimeOrderNet = netSettlement;
  if (allDeliveredOrders) {
    let allOrderEarnings = 0;
    for (const o of allDeliveredOrders) {
      const p = o.pricing || {};
      if (Number.isFinite(Number(p.receivable))) {
        allOrderEarnings += Number(p.receivable);
      } else {
        const sub = Number(p.subtotal || 0);
        const pack = Number(p.packingFee || 0);
        const disc = Number(p.discount || 0);
        const comm = Number(p.commission || p.platformCommission || 0);
        allOrderEarnings += Math.max(0, sub + pack - disc - comm);
      }
    }
    let allAdjustments = 0;
    for (const tx of allNonWithdrawDebits || []) {
      const amt = Number(tx.amount || 0);
      const cat = String(tx.category || tx.type || '').toLowerCase();
      if (amt < 0 && !cat.includes('withdraw') && !cat.includes('payout')) {
        allAdjustments += Math.abs(amt);
      }
    }
    allTimeOrderNet = Math.max(0, allOrderEarnings - allAdjustments);
  }
  const availableBalance = round2(Math.max(0, allTimeOrderNet - totalWithdrawn - pendingWithdrawals));

  return {
    partnerType: 'seller',
    partnerName: seller?.shopName || seller?.name || 'Seller',
    partnerCode: seller?.sellerCode || String(sid).slice(-6).toUpperCase(),
    period,
    from: start ? start.toISOString() : null,
    to: end.toISOString(),
    ordersCount: orders.length,
    netSettlement,
    grossEarnings,
    totalDeductions: round2(feesTotal + adjustmentsTotal),
    shares: buildShares(grossEarnings, feesTotal, adjustmentsTotal),
    customerPayments: {
      total: grossEarnings,
      itemSubtotal: round2(itemSubtotal),
      packagingFee: round2(packagingFee),
      vendorDiscounts: round2(vendorDiscounts),
      gstCollected: round2(gstCollected),
    },
    platformFees: {
      total: feesTotal,
      commission: round2(commission),
      commissionRatePct,
      paymentCollectionCharges: 0,
    },
    adjustments: {
      total: adjustmentsTotal,
      cancellationsAndReturns: round2(cancellationsAndReturns),
      otherAdjustments: round2(otherAdjustments),
    },
    wallet: {
      availableBalance,
      totalWithdrawn: round2(totalWithdrawn),
      pendingWithdrawals: round2(pendingWithdrawals),
    },
  };
}
