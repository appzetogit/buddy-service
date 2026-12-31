import { computeFeeGst, isGstin, splitGst } from '../../../../utils/feeGst.js';
import { isInTimeSlot, slotDescription } from '../../shared/timeSlot.js';
import mongoose from 'mongoose';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodFeeSettings } from '../../admin/models/feeSettings.model.js';
import { FoodDeliveryCommissionRule } from '../../admin/models/deliveryCommissionRule.model.js';
import { FoodOffer } from '../../admin/models/offer.model.js';
import { FoodItem } from '../../admin/models/food.model.js';
import { FoodCategory } from '../../admin/models/category.model.js';
import { HIDDEN_PUBLIC_CATEGORY_FILTER } from '../../shared/categoryWorkflow.js';
import { FoodAddon } from '../../restaurant/models/foodAddon.model.js';
import {
  checkOfferEligibility,
  computeOfferDiscount,
  getCreatedByType,
  isFreeDeliveryCoupon,
  logOfferAction,
  mapCouponRejectionMessage,
} from '../../admin/services/offer.service.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import {
  normalizeDeliveryPricing,
  slabStandardFee,
  modeFeeModifier,
  buildSpeedQuotes,
} from '../../../../utils/deliverySlabPricing.js';
import {
  resolveDistanceSlabQuote,
  resolveOrderDistanceKmAsync,
  applyDeliverySurcharges,
  resolveSpeedFeeModifier,
  resolveSpeedOption,
  isSpeedAutoByDistance,
  splitSpeedFeeShares,
  resolveActivePeakHourSurcharge,
} from './order.helpers.js';
import { FoodDeliveryBoySettings } from '../../admin/models/deliveryBoySettings.model.js';
import { validateRestaurantChainForItems } from './restaurant-chain-radius.service.js';
import { previewWaiver } from '../../../../core/membership/membership.service.js';
import {
  assertMaxRestaurants,
  assertMultiOrderAllowed,
} from './order-lifecycle.policy.js';

/**
 * Re-load cart lines from catalog. Never trust client prices / availability.
 * Returns hydrated items with server prices.
 * Supports both FoodItem (menu) and FoodAddon (complete-your-meal addons).
 */
export async function validateAndHydrateCartItems(items = [], at = new Date()) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new ValidationError('No items in order');
  }

  const ids = [
    ...new Set(
      items
        .map((it) => it.itemId || it.id || it._id)
        .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)))
        .map((id) => String(id)),
    ),
  ];

  if (ids.length === 0) {
    throw new ValidationError('Cart items are missing valid item ids');
  }

  const catalogItems = await FoodItem.find({ _id: { $in: ids } })
    .select(
      'name price variants image description foodType isAvailable preparationTime restaurantId categoryId approvalStatus availableFrom availableTo availableDays availableMonths',
    )
    .lean();

  const byId = new Map(catalogItems.map((doc) => [String(doc._id), { kind: 'item', doc }]));

  // A category switched off (by admin or by the restaurant itself) cannot be ordered from, e.g. from an old cart.
  const catIds = [...new Set(catalogItems.map((d) => (d.categoryId ? String(d.categoryId) : '')).filter(Boolean))];
  const restIds = [...new Set(catalogItems.map((d) => String(d.restaurantId || '')).filter(Boolean))];
  const [adminHiddenCats, ownHiddenRows] = await Promise.all([
    catIds.length ? FoodCategory.find({ _id: { $in: catIds }, ...HIDDEN_PUBLIC_CATEGORY_FILTER }).select('_id').lean() : [],
    restIds.length ? FoodRestaurant.find({ _id: { $in: restIds } }).select('hiddenCategoryIds').lean() : [],
  ]);
  const adminHidden = new Set(adminHiddenCats.map((c) => String(c._id)));
  const ownHidden = new Set(ownHiddenRows.flatMap((r) => (r.hiddenCategoryIds || []).map((id) => `${r._id}:${id}`)));

  const missingIds = ids.filter((id) => !byId.has(id));
  if (missingIds.length > 0) {
    const addonDocs = await FoodAddon.find({
      _id: { $in: missingIds },
      isDeleted: { $ne: true },
    })
      .select('restaurantId draft published approvalStatus isAvailable')
      .lean();

    for (const addon of addonDocs) {
      byId.set(String(addon._id), { kind: 'addon', doc: addon });
    }
  }

  const hydrated = [];

  for (const line of items) {
    const itemId = String(line.itemId || line.id || line._id || '');
    const entry = byId.get(itemId);
    if (!entry) {
      throw new ValidationError(
        `Item "${line.name || itemId}" is no longer available. Please refresh your cart.`,
      );
    }

    if (entry.kind === 'addon') {
      const addon = entry.doc;
      const payload = addon.published || addon.draft;
      if (!payload) {
        throw new ValidationError(
          `Addon "${line.name || itemId}" is no longer available. Please refresh your cart.`,
        );
      }
      if (addon.approvalStatus && addon.approvalStatus !== 'approved') {
        throw new ValidationError(`"${payload.name}" is not available for ordering`);
      }
      if (addon.isAvailable === false) {
        throw new ValidationError(`"${payload.name}" is currently unavailable`);
      }

      const lineRestaurantId = String(line.restaurantId || '');
      if (lineRestaurantId && String(addon.restaurantId) !== lineRestaurantId) {
        throw new ValidationError(`"${payload.name}" does not belong to the selected restaurant`);
      }

      const unitPrice = Number(payload.price) || 0;
      const qty = Math.max(1, Number(line.quantity) || 1);
      const image =
        payload.image ||
        (Array.isArray(payload.images) ? payload.images[0] : '') ||
        line.image ||
        '';

      hydrated.push({
        ...line,
        itemId: String(addon._id),
        name: payload.name,
        price: unitPrice,
        variantId: undefined,
        variantName: undefined,
        variantPrice: unitPrice,
        quantity: qty,
        image,
        description: line.description || payload.description || '',
        isVeg: line.isVeg !== false,
        isAddon: true,
        restaurantId: String(addon.restaurantId),
      });
      continue;
    }

    const doc = entry.doc;
    if (doc.approvalStatus && doc.approvalStatus !== 'approved') {
      throw new ValidationError(`"${doc.name}" is not available for ordering`);
    }
    if (doc.isAvailable === false) {
      throw new ValidationError(`"${doc.name}" is currently unavailable`);
    }
    if (doc.categoryId && (adminHidden.has(String(doc.categoryId)) || ownHidden.has(`${doc.restaurantId}:${doc.categoryId}`))) {
      throw new ValidationError(`"${doc.name}" is currently unavailable`);
    }

    if (!isInTimeSlot(doc, at)) {
      throw new ValidationError(`"${doc.name}" can be ordered only ${slotDescription(doc)}. Schedule it for a time inside that window.`);
    }

    const lineRestaurantId = String(line.restaurantId || '');
    if (lineRestaurantId && String(doc.restaurantId) !== lineRestaurantId) {
      throw new ValidationError(`"${doc.name}" does not belong to the selected restaurant`);
    }

    let unitPrice = Number(doc.price) || 0;
    let variantName = line.variantName || undefined;
    let variantId = line.variantId ? String(line.variantId) : undefined;

    if (Array.isArray(doc.variants) && doc.variants.length > 0) {
      const normalizeName = (value) =>
        String(value || '')
          .trim()
          .toLowerCase();
      const linePrice = Number(line.variantPrice ?? line.price);

      let variant =
        (variantId && doc.variants.find((v) => String(v._id) === variantId)) ||
        (variantName &&
          doc.variants.find((v) => normalizeName(v.name) === normalizeName(variantName))) ||
        null;

      // Reorder / legacy carts may send line price without a variantId — match by price.
      if (!variant && Number.isFinite(linePrice) && linePrice > 0) {
        variant = doc.variants.find((v) => Number(v.price) === linePrice) || null;
      }

      if (!variant && (variantId || variantName)) {
        throw new ValidationError(`Selected option for "${doc.name}" is no longer available`);
      }

      if (variant) {
        unitPrice = Number(variant.price) || 0;
        variantName = variant.name;
        variantId = String(variant._id);
      }
    }

    const qty = Math.max(1, Number(line.quantity) || 1);
    hydrated.push({
      ...line,
      itemId: String(doc._id),
      name: doc.name,
      price: unitPrice,
      variantId,
      variantName,
      variantPrice: unitPrice,
      quantity: qty,
      image: line.image || doc.image || '',
      description: line.description || doc.description || '',
      isVeg: doc.foodType === 'Veg',
      isAddon: false,
      preparationTime: line.preparationTime || doc.preparationTime,
      restaurantId: String(doc.restaurantId),
    });
  }

  return hydrated;
}

function resolveRestaurantImage(restaurant) {
  if (!restaurant) return '';
  if (typeof restaurant.profileImage === 'string' && restaurant.profileImage) {
    return restaurant.profileImage;
  }
  const cover = Array.isArray(restaurant.coverImages) ? restaurant.coverImages[0] : null;
  if (typeof cover === 'string') return cover;
  if (cover && typeof cover === 'object') {
    return cover.url || cover.secure_url || cover.src || '';
  }
  return '';
}

/**
 * Group cart items by restaurant with per-restaurant subtotal + packaging.
 * Packaging: restaurant.packagingFee if set, else global feeSettings.packagingFee (once per restaurant).
 */
export function buildRestaurantGroups(items, restaurants, defaultPackagingFee = 0) {
  const restaurantById = new Map(
    (restaurants || []).map((r) => [String(r._id), r]),
  );
  const groups = [];
  const seen = new Map();

  for (const item of items || []) {
    const rid = String(item.restaurantId || '');
    if (!rid) continue;

    let group = seen.get(rid);
    if (!group) {
      const restaurant = restaurantById.get(rid);
      const packaging =
        restaurant?.packagingFee != null && Number.isFinite(Number(restaurant.packagingFee))
          ? Number(restaurant.packagingFee)
          : Number(defaultPackagingFee) || 0;

      group = {
        restaurantId: rid,
        restaurantName:
          restaurant?.restaurantName || restaurant?.name || item.restaurant || 'Restaurant',
        restaurantImage: resolveRestaurantImage(restaurant),
        items: [],
        subtotal: 0,
        packagingFee: Math.max(0, packaging),
        gstApplied: isGstin(restaurant?.gstNumber),
      };
      seen.set(rid, group);
      groups.push(group);
    }

    const lineTotal = (Number(item.price) || 0) * (Number(item.quantity) || 1);
    group.items.push(item);
    group.subtotal = Number((group.subtotal + lineTotal).toFixed(2));
  }

  return groups;
}

export async function calculateOrderPricing(userId, dto) {
  const rawItems = Array.isArray(dto.items) ? dto.items : [];
  // A scheduled order is checked against its delivery time, not the time it is placed.
  const items = await validateAndHydrateCartItems(rawItems, dto.scheduledAt ? new Date(dto.scheduledAt) : new Date());

  await validateRestaurantChainForItems(items);

  // Identify unique restaurants (preserve cart order)
  const restaurantIds = [...new Set(items.map((it) => it.restaurantId).filter(Boolean))];
  if (dto.restaurantId && !restaurantIds.includes(dto.restaurantId)) {
    restaurantIds.push(dto.restaurantId);
  }

  if (restaurantIds.length === 0) throw new ValidationError('No restaurant specified');

  assertMaxRestaurants(
    restaurantIds.map((id) => ({ restaurantId: id })),
  );

  const restaurantsRaw = await FoodRestaurant.find({ _id: { $in: restaurantIds } })
    .select(
      'status location name restaurantName packagingFee prepTimeMinutes profileImage coverImages isAcceptingOrders profileReviewStatus docsHold gstNumber',
    )
    .lean();

  if (restaurantsRaw.length === 0) throw new ValidationError('Restaurants not found');

  const restaurantById = new Map(restaurantsRaw.map((r) => [String(r._id), r]));
  const restaurants = restaurantIds
    .map((id) => restaurantById.get(String(id)))
    .filter(Boolean);

  if (restaurants.length === 0) throw new ValidationError('Restaurants not found');

  for (const r of restaurants) {
    if (
      r.status !== 'approved' ||
      r.docsHold ||
      r.profileReviewStatus === 'pending' ||
      // The bill quote does not know the chosen slot; a switched-off restaurant may still take a
      // scheduled order. createOrder re-checks this strictly (instant orders stay blocked there).
      (r.isAcceptingOrders === false && !dto.allowScheduling && !dto.scheduledAt)
    ) {
      throw new ValidationError(
        `Restaurant ${r.restaurantName || r.name} is not accepting orders`,
      );
    }
  }

  const feeDoc = await FoodFeeSettings.findOne({ isActive: true })
    .sort({ createdAt: -1 })
    .lean();
  const feeSettings = feeDoc || {
    deliveryFee: 0,
    deliveryFeeRanges: [],
    freeDeliveryThreshold: 0,
    platformFee: 0,
    packagingFee: 0,
    gstRate: 0,
  };

  let tip = 0;
  if (dto.tip !== undefined && dto.tip !== null) {
    if (!feeSettings.tipsEnabled) throw new ValidationError('Tips are not enabled');
    const rawTip = Number(dto.tip);
    if (!Number.isFinite(rawTip) || rawTip < 0) throw new ValidationError('Invalid tip amount');
    const tipMaxAmount = Number(feeSettings.tipMaxAmount);
    if (Number.isFinite(tipMaxAmount) && rawTip > tipMaxAmount) {
      throw new ValidationError(`Tip cannot exceed ${tipMaxAmount}`);
    }
    tip = rawTip;
  }

  // Self pickup: the customer collects it, so there is no rider to pay, tip
  // or charge for (delivery, speed and peak-hour fees are all 0).
  const isPickup = String(dto.fulfillment || '').toLowerCase() === 'pickup';
  if (isPickup) tip = 0;

  let deliveryBoySettings = await FoodDeliveryBoySettings.findOne({ isActive: true })
    .sort({ createdAt: -1 })
    .lean();
  if (!deliveryBoySettings) {
    deliveryBoySettings = await FoodDeliveryBoySettings.findOne()
      .sort({ createdAt: -1 })
      .lean();
  }
  assertMultiOrderAllowed(deliveryBoySettings, restaurantIds.length);

  const defaultPackagingFee =
    feeSettings.packagingFee != null ? Number(feeSettings.packagingFee) : 0;
  let platformFee = feeSettings.platformFee != null ? Number(feeSettings.platformFee) : 0;

  const restaurantGroups = buildRestaurantGroups(items, restaurants, defaultPackagingFee);
  const foodSubtotal = restaurantGroups.reduce((sum, g) => sum + (Number(g.subtotal) || 0), 0);
  const packagingFee = restaurantGroups.reduce(
    (sum, g) => sum + (Number(g.packagingFee) || 0),
    0,
  );
  // Alias: subtotal kept for backward compatibility with existing clients
  const subtotal = foodSubtotal;

  const totalItemCount = items.reduce(
    (sum, it) => sum + (Number(it.quantity) || 1),
    0,
  );

  const freeThreshold = Number(feeSettings.freeDeliveryThreshold || 0);

  const userLoc = dto?.deliveryAddress?.location?.coordinates;
  let distanceKm = await resolveOrderDistanceKmAsync(restaurants, userLoc);
  if (!Number.isFinite(distanceKm)) distanceKm = 0;

  const splitEnabled = deliveryBoySettings
    ? deliveryBoySettings.splitOrderEnabled !== false
    : true;
  const splitThreshold = Number(deliveryBoySettings?.splitOrderThreshold ?? 20);
  const isSplitOrder = Boolean(
    splitEnabled && splitThreshold > 0 && totalItemCount >= splitThreshold,
  );
  const isMultiRestaurant = restaurants.length > 1;

  let baseDeliveryFee = 0;
  let baseRiderFee = 0;
  let deliveryFeeSource = 'none';
  const isFreeByThreshold =
    Number.isFinite(freeThreshold) && freeThreshold > 0 && subtotal >= freeThreshold;
  const defaultDeliveryFee = Math.max(0, Number(feeSettings.deliveryFee) || 0);

  // Base: distance slab userCharge / deliveryBoyFee, else Default Delivery Fee.
  // Free delivery (threshold/coupon) only waives customer charge; rider still paid per slab.
  {
    const rules = await FoodDeliveryCommissionRule.find({ status: true }).lean();
    if (rules?.length > 0) {
      const quote = resolveDistanceSlabQuote(distanceKm, rules);
      if (quote.matched) {
        baseDeliveryFee = quote.userCharge;
        baseRiderFee = quote.deliveryBoyFee;
        deliveryFeeSource = isFreeByThreshold ? 'free' : 'distance';
      } else {
        baseDeliveryFee = defaultDeliveryFee;
        baseRiderFee = defaultDeliveryFee;
        deliveryFeeSource = isFreeByThreshold ? 'free' : 'default';
      }
    } else {
      baseDeliveryFee = defaultDeliveryFee;
      baseRiderFee = defaultDeliveryFee;
      deliveryFeeSource = isFreeByThreshold ? 'free' : 'default';
    }
  }

  // Admin's Delivery Pricing slabs (off by default): the customer's base fee comes from the road km instead of
  // the commission-rule slab. The rider's pay (baseRiderFee) still follows the commission rules above.
  const slabCfg = normalizeDeliveryPricing(deliveryBoySettings?.deliveryPricing);
  if (slabCfg.enabled && slabCfg.baseFeeSource === 'slabs' && !isPickup) {
    baseDeliveryFee = slabStandardFee(distanceKm, slabCfg);
    deliveryFeeSource = isFreeByThreshold ? 'free' : 'distance';
  }

  if (isPickup) {
    if (restaurants.length > 1) {
      throw new ValidationError('Pickup is available for one restaurant at a time');
    }
    baseDeliveryFee = 0;
    baseRiderFee = 0;
    deliveryFeeSource = 'pickup';
  }

  // Order: base → Delivery Speed Options → multi-resto / split surcharges
  const speedOptions = Array.isArray(deliveryBoySettings?.deliverySpeedOptions)
    ? deliveryBoySettings.deliverySpeedOptions.filter((o) => o && o.isEnabled !== false)
    : [];
  const speedAuto = isSpeedAutoByDistance(deliveryBoySettings);
  if (!speedAuto && speedOptions.length > 0 && (dto.deliverySpeedOptionId || dto.deliveryOption)) {
    const speedId = String(dto.deliverySpeedOptionId || '').trim();
    const speedName = String(dto.deliveryOption || '').trim().toLowerCase();
    const matched = speedOptions.find(
      (o) =>
        (speedId && String(o.id) === speedId) ||
        (speedName && String(o.name || '').trim().toLowerCase() === speedName),
    );
    if (!matched) {
      throw new ValidationError('Selected delivery speed is no longer available');
    }
  }

  const pickedSpeedOption = speedOptions.length > 0
    ? resolveSpeedOption(
      deliveryBoySettings,
      dto.deliverySpeedOptionId,
      dto.deliveryOption,
      distanceKm,
    )
    : null;
  // Dynamic ETA + mode price add-on for options tied to a mode (Standard / Priority / Saver).
  const prepMinutes = restaurants.reduce((m, r) => Math.max(m, Number(r.prepTimeMinutes) || 0), 0);
  const speedQuotes = buildSpeedQuotes(speedOptions, { km: distanceKm, prepMinutes }, slabCfg);
  const pickedQuote = speedQuotes.find((q) => q.id === pickedSpeedOption?.id) || null;
  const matchedSpeedOption = pickedQuote
    ? {
      ...pickedSpeedOption,
      feeModifier: modeFeeModifier(pickedQuote.speedMode, slabCfg),
      time: pickedQuote.time,
      estimatedTime: pickedQuote.estimatedTime,
    }
    : pickedSpeedOption;
  const rawSpeedFeeModifier = matchedSpeedOption
    ? Number(matchedSpeedOption.feeModifier) || 0
    : (speedOptions.length > 0
      ? resolveSpeedFeeModifier(
        deliveryBoySettings,
        dto.deliverySpeedOptionId,
        dto.deliveryOption,
      )
      : 0);

  // Customer: base → multi-resto / split surcharges (speed applied below only when delivery is not waived)
  const multiCharge = isMultiRestaurant
    ? Math.max(0, Number(deliveryBoySettings?.multiOrderAdditionalCharge) || 0)
    : 0;
  const splitExtraCustomer = isSplitOrder ? baseDeliveryFee : 0;
  const customerSurcharge = multiCharge + splitExtraCustomer;
  const baseCustomerDeliveryFee = Math.max(0, baseDeliveryFee + customerSurcharge);

  // Free delivery (threshold or free-delivery coupon): customer pays ₹0 — speed fee must not apply.
  let deliveryWaived = isFreeByThreshold || isPickup;
  const codeRaw = dto.couponCode
    ? String(dto.couponCode).trim().toUpperCase()
    : '';
  if (!deliveryWaived && codeRaw) {
    const now = new Date();
    const offer = await FoodOffer.findOne({
      couponCode: codeRaw,
      isDeleted: { $ne: true },
      $or: [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false } }],
    }).lean();
    if (offer && isFreeDeliveryCoupon(offer)) {
      const eligibility = await checkOfferEligibility(offer, {
        userId,
        restaurantIds,
        subtotal,
        isMultiRestaurant,
        now,
      });
      if (eligibility.eligible) {
        deliveryWaived = true;
      }
    }
  }

  const speedFeeModifier = deliveryWaived ? 0 : rawSpeedFeeModifier;
  const speedShares = deliveryWaived
    ? {
      speedShareAdmin: 0,
      speedShareDriver: 0,
      speedShareRestaurant: 0,
      adminBearsNegative: false,
    }
    : splitSpeedFeeShares(speedFeeModifier, {
      driverShareAmount: matchedSpeedOption?.driverShareAmount,
    });
  const speedAdjustment = Number(speedFeeModifier) || 0;

  // Peak Hour surcharge: a flat admin-kept charge during admin-configured recurring
  // windows (lunch rush, evening peak, festival days). Not split with the rider, and
  // waived whenever delivery itself is waived (threshold / free-delivery coupon).
  const peakHourSurcharge = deliveryWaived ? null : await resolveActivePeakHourSurcharge();
  const peakHourCharge = peakHourSurcharge ? Number(peakHourSurcharge.charge) || 0 : 0;

  const deliveryFee = deliveryWaived
    ? baseCustomerDeliveryFee
    : Math.max(0, baseCustomerDeliveryFee + speedAdjustment + peakHourCharge);

  // Rider: slab/default + multi/split; speed driver share only when customer delivery is not fully waived
  const riderSurchargeResult = applyDeliverySurcharges(baseRiderFee, {
    isMultiRestaurant,
    isSplitOrder,
    deliveryBoySettings,
  });
  const riderFee = isPickup
    ? 0
    : Number(
      (riderSurchargeResult.fee + (deliveryWaived ? 0 : speedShares.speedShareDriver)).toFixed(2),
    );
  const deliveryMarginBase = Math.max(
    0,
    Number(
      (baseDeliveryFee + customerSurcharge - riderSurchargeResult.fee).toFixed(2),
    ),
  );

  const deliveryFeeBreakdown = {
    source: deliveryFeeSource,
    distanceKm,
    isMultiRestaurant,
    isSplitOrder,
    totalItems: totalItemCount,
    multiplier: isSplitOrder ? 2 : 1,
    additionalCharge: customerSurcharge,
    speedOptionId: matchedSpeedOption?.id || null,
    speedOptionName: matchedSpeedOption?.name || '',
    speedAutoByDistance: speedAuto,
    // per-option price add-on + ETA for the cart cards (only while Delivery Pricing is on)
    speedQuotes: speedQuotes.length ? speedQuotes : undefined,
    speedEtaLabel: matchedSpeedOption?.time || '',
    speedEtaMinutes: Number(matchedSpeedOption?.estimatedTime) || 0,
    speedFeeModifier,
    speedFeeModifierSelected: deliveryWaived ? rawSpeedFeeModifier : speedFeeModifier,
    speedSkippedBecauseFreeDelivery: deliveryWaived,
    speedDriverShareConfigured: Math.max(0, Number(matchedSpeedOption?.driverShareAmount) || 0),
    speedShareAdmin: speedShares.speedShareAdmin,
    speedShareRestaurant: 0,
    speedShareDriver: speedShares.speedShareDriver,
    adminBearsNegativeSpeed: speedShares.adminBearsNegative,
    peakHourCharge,
    peakHourRuleId: peakHourSurcharge?.ruleId || null,
    peakHourRuleName: peakHourSurcharge?.name || null,
    baseFee: baseDeliveryFee,
    fee: deliveryFee,
    userCharge: baseDeliveryFee,
    deliveryBoyFee: baseRiderFee,
    riderBaseFee: isPickup ? 0 : riderSurchargeResult.fee,
    riderFee,
    riderAdditionalCharge: riderSurchargeResult.surcharge,
    deliveryMarginBase,
  };

  const gstRate = feeSettings.gstRate != null ? Number(feeSettings.gstRate) : 0;
  // Food GST only for the restaurants that have a GST number.
  const foodGst = splitGst(restaurantGroups.map((g) => (g.gstApplied ? g.subtotal : 0)), gstRate);
  const tax = foodGst.reduce((sum, gst) => sum + gst, 0);

  let discount = 0;
  let deliveryDiscount = 0;
  let platformSubsidy = 0;
  let couponCategory = null;
  let appliedCoupon = null;
  let couponError = null;

  // Free-delivery threshold: customer pays ₹0 delivery; admin bears the waived fee
  // (same accounting as a free-delivery coupon). Rider fee stays in breakdown.
  if (isFreeByThreshold && deliveryFee > 0) {
    deliveryDiscount = deliveryFee;
    platformSubsidy = deliveryFee;
  }

  if (codeRaw) {
    const now = new Date();
    const offer = await FoodOffer.findOne({
      couponCode: codeRaw,
      isDeleted: { $ne: true },
      $or: [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false } }],
    }).lean();

    if (offer) {
      const eligibility = await checkOfferEligibility(offer, {
        userId,
        restaurantIds,
        subtotal,
        isMultiRestaurant,
        now,
      });

      if (eligibility.eligible) {
        const computed = computeOfferDiscount(offer, { subtotal, deliveryFee });
        discount = computed.discount;
        // Threshold free-delivery already waived the customer fee; don't double-count subsidy.
        if (!isFreeByThreshold) {
          deliveryDiscount = computed.deliveryDiscount;
          platformSubsidy = computed.platformSubsidy;
        }
        couponCategory = computed.couponCategory;
        appliedCoupon = {
          code: codeRaw,
          discount,
          deliveryDiscount: isFreeByThreshold ? 0 : computed.deliveryDiscount,
          platformSubsidy: isFreeByThreshold ? 0 : computed.platformSubsidy,
          couponCategory,
          createdBy: getCreatedByType(offer),
          offerId: offer._id,
        };
      } else {
        const createdBy = getCreatedByType(offer);
        couponError = {
          code: codeRaw,
          reason: eligibility.reason,
          message: mapCouponRejectionMessage(eligibility.reason, {
            minOrderValue: offer.minOrderValue,
            createdBy,
          }),
        };
        logOfferAction('failed', {
          couponCode: codeRaw,
          reason: eligibility.reason,
          userId,
        });
      }
    } else {
      couponError = {
        code: codeRaw,
        reason: 'invalid',
        message: mapCouponRejectionMessage('invalid'),
      };
      logOfferAction('failed', { couponCode: codeRaw, reason: 'invalid', userId });
    }
  }

  // Membership: the plan's ticked charges become free; the platform bears them (same books as a free-delivery coupon).
  let membership = null;
  let packagingWaived = 0;
  {
    const deliveryLeft = Math.max(0, deliveryFee - deliveryDiscount);
    const surcharge = Math.min(deliveryLeft, customerSurcharge);
    const m = await previewWaiver(userId, 'food', { delivery: deliveryLeft - surcharge, multiStore: surcharge, platformFee, packaging: packagingFee }, { distanceKm });
    if (m) {
      const deliveryWaivedByPlan = (m.waived.delivery || 0) + (m.waived.multiStore || 0);
      if (deliveryWaivedByPlan) {
        deliveryDiscount += deliveryWaivedByPlan;
        platformSubsidy += deliveryWaivedByPlan;
      }
      if (m.waived.platformFee) platformFee = Math.max(0, platformFee - m.waived.platformFee);
      // Restaurant still gets its packaging (settlement reads packagingFee); only the customer's bill drops.
      packagingWaived = m.waived.packaging || 0;
      membership = { membershipId: m.membershipId, planName: m.planName, tier: m.tier, waived: m.waived, total: m.total, limitReached: m.limitReached, remaining: m.remaining, deliveryRule: m.deliveryRule };
    }
  }

  const customerDeliveryFee = Math.max(0, deliveryFee - deliveryDiscount);
  // GST on delivery / platform / packaging is added on top, like the GST on food (all shown to the customer as GST).
  // Packaging is the restaurant's own charge, so it follows the same rule as its food.
  const packagingPaidShare = packagingFee > 0 ? (packagingFee - packagingWaived) / packagingFee : 0;
  const taxablePackaging = restaurantGroups.map((g) => (g.gstApplied ? g.packagingFee * packagingPaidShare : 0));
  const packagingGst = splitGst(taxablePackaging, feeSettings.packagingGstRate);
  const feeTax = computeFeeGst(
    { delivery: customerDeliveryFee, platform: platformFee, packaging: taxablePackaging.reduce((sum, amount) => sum + amount, 0) },
    { delivery: feeSettings.deliveryGstRate, platform: feeSettings.platformFeeGstRate, packaging: feeSettings.packagingGstRate },
  );
  const totalTax = tax + feeTax.feeGst;
  const total = Math.max(
    0,
    foodSubtotal + (packagingFee - packagingWaived) + customerDeliveryFee + platformFee + totalTax - discount + tip,
  );

  return {
    items,
    couponError,
    pricing: {
      subtotal,
      foodSubtotal,
      tax: totalTax,
      foodTax: tax,
      feeGst: feeTax.feeGst,
      deliveryGst: feeTax.deliveryGst,
      platformFeeGst: feeTax.platformFeeGst,
      packagingGst: feeTax.packagingGst,
      packagingFee,
      restaurantPackagingTotal: packagingFee,
      deliveryFee,
      deliveryDiscount,
      deliveryFeeBreakdown: deliveryFeeBreakdown || undefined,
      peakHourCharge,
      peakHourSurcharge,
      platformFee,
      discount,
      platformSubsidy,
      packagingWaived,
      membership,
      couponCategory,
      tip,
      fulfillment: isPickup ? 'pickup' : 'delivery',
      freeDeliveryThreshold: freeThreshold > 0 ? freeThreshold : undefined,
      total,
      currency: 'INR',
      couponCode: appliedCoupon?.code || null,
      couponCreatedBy: appliedCoupon?.createdBy || null,
      offerId: appliedCoupon?.offerId || null,
      appliedCoupon,
      couponError,
      restaurantGroups: restaurantGroups.map((g, i) => ({
        restaurantId: g.restaurantId,
        restaurantName: g.restaurantName,
        restaurantImage: g.restaurantImage,
        subtotal: g.subtotal,
        packagingFee: g.packagingFee,
        gstApplied: g.gstApplied,
        gstRate: g.gstApplied ? gstRate : 0,
        foodGst: foodGst[i],
        packagingGst: packagingGst[i],
        itemCount: g.items.reduce((n, it) => n + (Number(it.quantity) || 1), 0),
      })),
    },
  };
}
