import mongoose from 'mongoose';
import { ValidationError } from '../../../../core/auth/errors.js';
import { QuickFeeSettings } from '../models/feeSettings.model.js';
import { QuickCategory } from '../../models/category.model.js';
import { resolveLineGstRates } from './commission.service.js';
import { Seller } from '../../seller/models/seller.model.js';
import { FEE_GST_FIELDS, computeFeeGst, isGstin, roundParts, splitGst } from '../../../../utils/feeGst.js';
import {
  normalizeDeliveryPricing,
  slabStandardFee,
  modeFeeModifier,
  buildSpeedQuotes,
} from '../../../../utils/deliverySlabPricing.js';
import { previewWaiver } from '../../../../core/membership/membership.service.js';
import {
  getQuickDeliverySettings,
  resolveActiveQuickPeakHourSurcharge,
} from '../../services/quickDeliverySettings.service.js';
import {
  applyDeliverySurcharges,
  resolveSpeedOption,
  isSpeedAutoByDistance,
  splitSpeedFeeShares,
} from '../../../food/orders/services/order.helpers.js';

const DEFAULT_QUICK_FEE_SETTINGS = {
  deliveryFee: 25,
  deliveryFeeRanges: [],
  freeDeliveryThreshold: 0,
  platformFee: 0,
  minWithdrawalAmount: 0,
  maxWithdrawalAmount: 0,
  isActive: true,
};


const sanitizeFeeSettingsForApi = (doc) => {
  if (!doc) return null;
  // Strip legacy/private fields. gstRate and return window are obsolete —
  // GST + customer returns come from Header Categories.
  const {
    returnDeliveryCommission,
    returnPickupFee,
    gstRate: _legacyGstRate,
    returnWindowHours: _legacyReturnWindowHours,
    returnsEnabled: _legacyReturnsEnabled,
    ...rest
  } = doc;
  return rest;
};

export async function getFeeSettings() {
  const doc = await QuickFeeSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
  return { feeSettings: sanitizeFeeSettingsForApi(doc) };
}

export async function upsertFeeSettings(body) {
  const existing = await QuickFeeSettings.findOne({ isActive: true }).sort({ createdAt: -1 });
  if (existing) {
    const $set = {};
    const $unset = {};

    if (body.deliveryFeeRanges !== undefined) $set.deliveryFeeRanges = body.deliveryFeeRanges;

    if (body.platformFee === null) $unset.platformFee = 1;
    else if (body.platformFee !== undefined) $set.platformFee = body.platformFee;

    for (const k of FEE_GST_FIELDS) {
      if (body[k] === null) $unset[k] = 1;
      else if (body[k] !== undefined) $set[k] = body[k];
    }

    if (body.freeDeliveryThreshold === null) $unset.freeDeliveryThreshold = 1;
    else if (body.freeDeliveryThreshold !== undefined) {
      $set.freeDeliveryThreshold = body.freeDeliveryThreshold;
    }

    if (body.minWithdrawalAmount === null) $unset.minWithdrawalAmount = 1;
    else if (body.minWithdrawalAmount !== undefined) {
      $set.minWithdrawalAmount = body.minWithdrawalAmount;
    }

    if (body.maxWithdrawalAmount === null) $unset.maxWithdrawalAmount = 1;
    else if (body.maxWithdrawalAmount !== undefined) {
      $set.maxWithdrawalAmount = body.maxWithdrawalAmount;
    }

    if (body.isActive !== undefined) $set.isActive = body.isActive;

    const update = {};
    if (Object.keys($set).length) update.$set = $set;
    if (Object.keys($unset).length) update.$unset = $unset;
    if (!Object.keys(update).length) return sanitizeFeeSettingsForApi(existing.toObject());

    const updated = await QuickFeeSettings.findByIdAndUpdate(existing._id, update, { new: true }).lean();
    return sanitizeFeeSettingsForApi(updated);
  }

  const payload = {
    deliveryFeeRanges: body.deliveryFeeRanges ?? [],
    isActive: body.isActive ?? true,
    minWithdrawalAmount: body.minWithdrawalAmount ?? 0,
    maxWithdrawalAmount: body.maxWithdrawalAmount ?? 0,
  };
  if (body.platformFee !== undefined && body.platformFee !== null) payload.platformFee = body.platformFee;
  for (const k of FEE_GST_FIELDS) {
    if (body[k] !== undefined && body[k] !== null) payload[k] = body[k];
  }
  if (body.freeDeliveryThreshold !== undefined && body.freeDeliveryThreshold !== null) {
    payload.freeDeliveryThreshold = body.freeDeliveryThreshold;
  }

  const created = await QuickFeeSettings.create(payload);
  return sanitizeFeeSettingsForApi(created.toObject());
}

export async function getActiveFeeSettings() {
  const doc = await QuickFeeSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
  return doc || DEFAULT_QUICK_FEE_SETTINGS;
}

export async function calculateHandlingFeeFromProducts(products = []) {
  const ids = new Set();

  for (const product of products) {
    const candidates = [product?.headerId, product?.categoryId, product?.subcategoryId];
    candidates.forEach((value) => {
      const normalized =
        value && typeof value === 'object' && value._id ? String(value._id) : String(value || '').trim();
      if (normalized && mongoose.Types.ObjectId.isValid(normalized)) {
        ids.add(normalized);
      }
    });
  }

  if (!ids.size) return 0;

  const categories = await QuickCategory.find({ _id: { $in: Array.from(ids) } })
    .select('_id handlingFees')
    .lean();

  return categories.reduce(
    (maxFee, category) => Math.max(maxFee, Number(category?.handlingFees || 0)),
    0,
  );
}

export function matchFeeRange(ranges, distance, resolver) {
  if (!Array.isArray(ranges) || ranges.length === 0) return 0;
  const active = ranges.filter((r) => r && r.status !== false);
  const sorted = [...active].sort((a, b) => Number(a.min) - Number(b.min));
  let matched = null;
  for (let i = 0; i < sorted.length; i += 1) {
    const range = sorted[i] || {};
    const min = Number(range.min);
    const max = Number(range.max);
    if (!Number.isFinite(min) || !Number.isFinite(max)) continue;
    const isLast = i === sorted.length - 1;
    const inRange = isLast
      ? distance >= min && distance <= max
      : distance >= min && distance < max;
    if (inRange) {
      matched = range;
      break;
    }
  }
  return matched ? resolver(matched) : 0;
}

export function calculateCustomerDeliveryFee(feeSettings, distanceKm) {
  const distance = Number(distanceKm);
  if (!Number.isFinite(distance) || distance < 0) return 0;
  const ranges = Array.isArray(feeSettings.deliveryFeeRanges) ? feeSettings.deliveryFeeRanges : [];
  if (ranges.length > 0) {
    const fee = matchFeeRange(ranges, distance, (range) => Number(range.fee || 0));
    return Number.isFinite(fee) && fee > 0 ? fee : 0;
  }
  return 0;
}

export function calculateRiderEarning(feeSettings = {}, distanceKm) {
  const breakdown = calculateRiderEarningBreakdown(feeSettings, distanceKm);
  return Number(breakdown.earning || 0);
}

/**
 * Full rider payout breakdown for trip-history / return pickup UIs.
 * QC slabs use deliveryBoyBasePay (flat) and/or deliveryBoyPerKm.
 */
export function calculateRiderEarningBreakdown(feeSettings = {}, distanceKm) {
  const distance = Number(distanceKm);
  const empty = {
    earning: 0,
    basePayout: 0,
    perKmRate: 0,
    baseKm: 0,
    extraKm: 0,
    distanceKm: Number.isFinite(distance) && distance > 0 ? distance : 0,
  };
  if (!Number.isFinite(distance) || distance < 0) return empty;

  const ranges = Array.isArray(feeSettings.deliveryFeeRanges) ? feeSettings.deliveryFeeRanges : [];
  const active = ranges.filter((r) => r && r.status !== false);
  if (!active.length) return empty;

  let matched = null;
  const sorted = [...active].sort((a, b) => Number(a.min) - Number(b.min));
  for (let i = 0; i < sorted.length; i += 1) {
    const range = sorted[i] || {};
    const min = Number(range.min);
    const max = Number(range.max);
    if (!Number.isFinite(min) || !Number.isFinite(max)) continue;
    const isLast = i === sorted.length - 1;
    const inRange = isLast
      ? distance >= min && distance <= max
      : distance >= min && distance < max;
    if (inRange) {
      matched = range;
      break;
    }
  }
  if (!matched) return empty;

  const basePayout = Number(matched.deliveryBoyBasePay || 0);
  const perKmRate = Number(matched.deliveryBoyPerKm || 0);
  const baseKm = Number.isFinite(Number(matched.min)) ? Math.max(0, Number(matched.min)) : 0;
  const extraKm =
    perKmRate > 0 && basePayout <= 0
      ? Math.max(0, Math.round((distance - baseKm) * 1000) / 1000)
      : 0;

  let earning = 0;
  if (basePayout > 0) earning = basePayout;
  else if (perKmRate > 0) earning = distance * perKmRate;
  earning = Number.isFinite(earning) && earning > 0 ? Math.round(earning * 100) / 100 : 0;

  return {
    earning,
    basePayout: basePayout > 0 ? basePayout : earning,
    perKmRate,
    baseKm,
    extraKm,
    distanceKm: distance,
    matchedMin: Number(matched.min),
    matchedMax: Number(matched.max),
  };
}

export async function calculateQuickPricing({
  subtotal = 0,
  discount = 0,
  products = [],
  items = [],
  distanceKm = 0,
  packagingFee = 0,
  couponType = '',
  deliverySpeedOptionId = '',
  deliveryOption = '',
  sellerCount = 1,
  interSellerKm = 0,
  userId = null, // optional: lets an active membership make ticked charges free
} = {}) {
  const feeSettings = await getActiveFeeSettings();
  const deliverySettings = await getQuickDeliverySettings();
  const safeSubtotal = Number(subtotal || 0);
  const safeDiscount = Math.max(0, Number(discount || 0));
  const safePackagingFee = Number(packagingFee || 0);
  let platformFee = Number(feeSettings.platformFee || 0);

  let handlingFee = await calculateHandlingFeeFromProducts(products);

  const freeByCoupon = String(couponType || '').trim().toLowerCase() === 'free_delivery';
  // Admin's Delivery Pricing slabs (off by default) replace the distance-range fee; rider pay is unchanged.
  const slabCfg = normalizeDeliveryPricing(deliverySettings.deliveryPricing);
  let baseDeliveryFee = freeByCoupon
    ? 0
    : (slabCfg.enabled && slabCfg.baseFeeSource === 'slabs' ? slabStandardFee(distanceKm, slabCfg) : calculateCustomerDeliveryFee(feeSettings, distanceKm));

  const freeDeliveryThreshold = Number(feeSettings.freeDeliveryThreshold || 0);
  const freeByThreshold =
    baseDeliveryFee > 0 &&
    Number.isFinite(freeDeliveryThreshold) &&
    freeDeliveryThreshold > 0 &&
    safeSubtotal >= freeDeliveryThreshold;
  if (freeByThreshold) baseDeliveryFee = 0;
  const deliveryWaived = freeByCoupon || freeByThreshold;

  // ---- Same delivery-fee layering as Food: base -> speed option -> multi-store / split surcharges ----
  const totalItemCount = (Array.isArray(items) ? items : []).reduce(
    (sum, item) => sum + (Number(item?.quantity) || 1),
    0,
  );
  const isSplitOrder = Boolean(
    deliverySettings.splitOrderEnabled &&
      deliverySettings.splitOrderThreshold > 0 &&
      totalItemCount >= deliverySettings.splitOrderThreshold,
  );
  const isMultiSeller = Number(sellerCount) > 1;

  const speedOptions = (deliverySettings.deliverySpeedOptions || []).filter((o) => o && o.isEnabled !== false);
  const speedSettings = { autoSpeedByDistance: deliverySettings.autoSpeedByDistance, deliverySpeedOptions: speedOptions };
  if (!isSpeedAutoByDistance(speedSettings) && speedOptions.length > 0 && (deliverySpeedOptionId || deliveryOption)) {
    const speedId = String(deliverySpeedOptionId || '').trim();
    const speedName = String(deliveryOption || '').trim().toLowerCase();
    const found = speedOptions.find(
      (o) =>
        (speedId && String(o.id) === speedId) ||
        (speedName && String(o.name || '').trim().toLowerCase() === speedName),
    );
    if (!found) throw new ValidationError('Selected delivery speed is no longer available');
  }
  const pickedSpeedOption = speedOptions.length
    ? resolveSpeedOption(speedSettings, deliverySpeedOptionId, deliveryOption, distanceKm)
    : null;
  // Dynamic ETA + mode price add-on for options tied to a mode (Standard / Priority / Saver).
  const speedQuotes = buildSpeedQuotes(speedOptions, { km: distanceKm, prepMinutes: 0 }, slabCfg);
  const pickedQuote = speedQuotes.find((q) => q.id === pickedSpeedOption?.id) || null;
  const matchedSpeedOption = pickedQuote
    ? {
      ...pickedSpeedOption,
      feeModifier: modeFeeModifier(pickedQuote.speedMode, slabCfg),
      time: pickedQuote.time,
      estimatedTime: pickedQuote.estimatedTime,
    }
    : pickedSpeedOption;
  const rawSpeedFee = matchedSpeedOption ? Number(matchedSpeedOption.feeModifier) || 0 : 0;

  const multiCharge = isMultiSeller ? Math.max(0, Number(deliverySettings.multiOrderAdditionalCharge) || 0) : 0;
  const splitExtraCustomer = isSplitOrder ? baseDeliveryFee : 0;
  const customerSurcharge = multiCharge + splitExtraCustomer;
  const baseCustomerDeliveryFee = Math.max(0, baseDeliveryFee + customerSurcharge);

  const speedFeeModifier = deliveryWaived ? 0 : rawSpeedFee;
  const speedShares = deliveryWaived
    ? { speedShareAdmin: 0, speedShareDriver: 0, adminBearsNegative: false }
    : splitSpeedFeeShares(speedFeeModifier, { driverShareAmount: matchedSpeedOption?.driverShareAmount });

  // Peak Hour surcharge: a flat admin-kept charge during admin-configured recurring windows or
  // festival date ranges. Not split with the rider, and waived whenever delivery is waived.
  const peakHourSurcharge = deliveryWaived ? null : await resolveActiveQuickPeakHourSurcharge();
  const peakHourCharge = peakHourSurcharge ? Number(peakHourSurcharge.charge) || 0 : 0;

  let deliveryFee = deliveryWaived
    ? baseCustomerDeliveryFee
    : Math.max(0, baseCustomerDeliveryFee + speedFeeModifier + peakHourCharge);

  const baseRiderFee = calculateRiderEarning(feeSettings, distanceKm);
  const riderSurcharge = applyDeliverySurcharges(baseRiderFee, {
    isMultiRestaurant: isMultiSeller,
    isSplitOrder,
    deliveryBoySettings: deliverySettings,
  });
  const riderFee = Number(
    (riderSurcharge.fee + (deliveryWaived ? 0 : speedShares.speedShareDriver)).toFixed(2),
  );

  const deliveryFeeBreakdown = {
    distanceKm,
    interSellerKm: Number(interSellerKm) || 0,
    isMultiSeller,
    sellerCount: Number(sellerCount) || 1,
    isSplitOrder,
    totalItems: totalItemCount,
    multiplier: isSplitOrder ? 2 : 1,
    additionalCharge: customerSurcharge,
    speedOptionId: matchedSpeedOption?.id || null,
    speedQuotes: speedQuotes.length ? speedQuotes : undefined,
    speedFeeModifier,
    speedSkippedBecauseFreeDelivery: deliveryWaived,
    speedShareAdmin: speedShares.speedShareAdmin,
    speedShareDriver: speedShares.speedShareDriver,
    peakHourCharge,
    peakHourRuleId: peakHourSurcharge?.ruleId || null,
    peakHourRuleName: peakHourSurcharge?.name || null,
    baseFee: baseDeliveryFee,
    fee: deliveryFee,
    deliveryBoyFee: baseRiderFee,
    riderBaseFee: riderSurcharge.fee,
    riderFee,
    riderAdditionalCharge: riderSurcharge.surcharge,
  };

  // Product GST: the Header Category's %, on the price after the discount, and only for the sellers that
  // have a GST number.
  const lines = Array.isArray(items) ? items : [];
  const sellerIds = [...new Set(lines.map((item) => String(item?.sellerId || '')).filter((id) => mongoose.isValidObjectId(id)))];
  const [headerRates, sellers] = await Promise.all([
    resolveLineGstRates(lines, products),
    sellerIds.length ? Seller.find({ _id: { $in: sellerIds } }).select('documents.gstNumber').lean() : [],
  ]);
  const gstSellers = new Set(sellers.filter((s) => isGstin(s.documents?.gstNumber)).map((s) => String(s._id)));
  const lineGstRates = lines.map((item, i) => (gstSellers.has(String(item?.sellerId || '')) ? headerRates[i] : 0));
  const discountShare = safeSubtotal > 0 ? Math.min(1, safeDiscount / safeSubtotal) : 0;
  const perSeller = sellerIds.map((sellerId) => {
    let itemGst = 0;
    let packaging = 0;
    lines.forEach((item, i) => {
      if (String(item?.sellerId || '') !== sellerId) return;
      const quantity = Number(item?.quantity || 0);
      const lineTotal = Number(item?.lineTotal) || Math.max(0, Number(item?.price || 0) * quantity);
      itemGst += lineTotal * (1 - discountShare) * (lineGstRates[i] / 100);
      packaging += Number(item?.packingFee || 0) * quantity;
    });
    return { sellerId, gstApplied: gstSellers.has(sellerId), itemGst, packaging };
  });
  const itemGstParts = roundParts(perSeller.map((s) => s.itemGst));
  const gst = itemGstParts.reduce((sum, part) => sum + part, 0);

  // Membership: ticked charges become free for this customer. Rider pay is separate (computed above),
  // so the platform bears the waived amount. Sellers keep their packaging (pricing.packagingFee is unchanged).
  let membership = null;
  let packagingWaived = 0;
  if (userId) {
    const surcharge = Math.min(deliveryFee, customerSurcharge);
    const m = await previewWaiver(userId, 'quick', {
      delivery: deliveryFee - surcharge,
      multiStore: surcharge,
      platformFee,
      handlingFee,
      packaging: safePackagingFee,
    }, { distanceKm });
    if (m) {
      deliveryFee = Math.max(0, deliveryFee - (m.waived.delivery || 0) - (m.waived.multiStore || 0));
      if (m.waived.platformFee) platformFee = Math.max(0, platformFee - m.waived.platformFee);
      if (m.waived.handlingFee) handlingFee = Math.max(0, handlingFee - m.waived.handlingFee);
      packagingWaived = m.waived.packaging || 0;
      membership = { membershipId: m.membershipId, planName: m.planName, tier: m.tier, waived: m.waived, total: m.total, limitReached: m.limitReached, remaining: m.remaining, deliveryRule: m.deliveryRule };
    }
  }

  // GST on delivery / platform / packaging / handling charges: added on top and counted inside `gst`.
  // Packaging is the seller's own charge, so it follows the same rule as the products.
  const packagingPaidShare = safePackagingFee > 0 ? (safePackagingFee - packagingWaived) / safePackagingFee : 0;
  const taxablePackaging = perSeller.map((s) => (s.gstApplied ? s.packaging * packagingPaidShare : 0));
  const feeTax = computeFeeGst(
    { delivery: deliveryFee, platform: platformFee, packaging: taxablePackaging.reduce((sum, amount) => sum + amount, 0), handling: handlingFee },
    {
      delivery: feeSettings.deliveryGstRate,
      platform: feeSettings.platformFeeGstRate,
      packaging: feeSettings.packagingGstRate,
      handling: feeSettings.handlingFeeGstRate,
    },
  );
  const packagingGstParts = splitGst(taxablePackaging, feeSettings.packagingGstRate);
  const itemGst = gst;
  const totalGst = itemGst + feeTax.feeGst;

  const total = Math.max(
    0,
    safeSubtotal + deliveryFee + platformFee + totalGst + (safePackagingFee - packagingWaived) + handlingFee - safeDiscount,
  );

  return {
    pricing: {
      subtotal: safeSubtotal,
      gst: totalGst,
      itemGst,
      feeGst: feeTax.feeGst,
      deliveryGst: feeTax.deliveryGst,
      platformFeeGst: feeTax.platformFeeGst,
      packagingGst: feeTax.packagingGst,
      handlingGst: feeTax.handlingGst,
      sellerGst: perSeller.map((s, i) => ({ sellerId: s.sellerId, gstApplied: s.gstApplied, itemGst: itemGstParts[i], packagingGst: packagingGstParts[i] })),
      tax: 0,
      packagingFee: safePackagingFee,
      packagingWaived,
      membership,
      deliveryFee,
      platformFee,
      handlingFee,
      discount: safeDiscount,
      total,
      currency: 'INR',
      deliveryFeeBreakdown,
      peakHourCharge,
      peakHourSurcharge,
    },
    lineGstRates,
    deliveryMeta: {
      riderFee,
      isSplitOrder,
      isMultiSeller,
      speedOption: matchedSpeedOption || null,
    },
    snapshots: {
      feeSettings,
    },
  };
}

export async function getRiderEarning(distanceKm) {
  const feeSettings = await getActiveFeeSettings();
  return calculateRiderEarning(feeSettings, distanceKm);
}
