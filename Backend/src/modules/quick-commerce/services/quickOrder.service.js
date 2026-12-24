import mongoose from 'mongoose';
import { applyPrepExtension, MAX_EXTRA_PREP_MINUTES } from '../utils/prepExtend.helpers.js';
import { logger } from '../../../utils/logger.js';
import { getIO, rooms } from '../../../config/socket.js';
import { Seller } from '../seller/models/seller.model.js';
import { SellerOrder } from '../seller/models/sellerOrder.model.js';
import { SellerTransaction } from '../seller/models/sellerTransaction.model.js';
import { QuickOrder } from '../models/order.model.js';
import { FoodDeliveryPartner } from '../../food/delivery/models/deliveryPartner.model.js';
import {
  pushStatusHistory,
  notifyOwnerSafely,
  notifyOwnersSafely,
  buildDeliverySocketPayload,
  enqueueOrderEvent,
  isStatusAdvance,
  generateFourDigitDeliveryOtp,
} from '../../food/orders/services/order.helpers.js';
import { scorePointsByRoadDistance } from '../../../services/roadDistance.service.js';
import { dispatchQuickOrder } from './quickDispatch.service.js';
import { dropSellerFromQuickOrder, releaseRidersForCancelledQuickOrder } from './quickOrderFlows.service.js';
import * as foodTransactionService from '../../food/orders/services/foodTransaction.service.js';
import { ValidationError, NotFoundError } from '../../../core/auth/errors.js';
import { emitQuickCommerceStatusUpdate } from './quickStatusRealtime.service.js';
import { processQuickOrderRefund } from './quickRefund.service.js';
import { restoreQuickOrderStockOnce } from '../utils/stock.helpers.js';
import { isQuickOrderVisibleToSeller } from '../utils/sellerOrderVisibility.helpers.js';
import { resolveSellerReceivable } from '../utils/sellerReceivable.helpers.js';
import { restoreSellerCouponUsageForOrder } from '../utils/sellerCouponUsage.helpers.js';

/**
 * Status mapping from SellerOrder to Parent QuickOrder (FoodOrder)
 */
const SELLER_TO_PARENT_STATUS_MAP = {
  pending: "placed",
  confirmed: "confirmed",
  packed: "preparing",
  ready_for_pickup: "ready_for_pickup",
  out_for_delivery: "picked_up",
  delivered: "delivered",
  cancelled: "cancelled_by_restaurant",
};

/** Seller leg status -> the store stop's state on a multi-store order. */
const SELLER_TO_PICKUP_STATUS_MAP = {
  pending: 'pending',
  confirmed: 'accepted',
  packed: 'preparing',
  ready_for_pickup: 'ready',
};

/** Overall order status from the live store stops: ready only when every store is ready. */
const aggregateFromPickups = (order) => {
  const active = (order.pickups || []).filter(
    (p) => !p.permanentlyDropped && String(p.status || '') !== 'cancelled',
  );
  const statuses = active.map((p) => String(p.status || ''));
  if (statuses.length && statuses.every((st) => ['ready', 'picked_up'].includes(st))) return 'ready_for_pickup';
  if (statuses.some((st) => ['preparing', 'ready'].includes(st))) return 'preparing';
  return 'confirmed';
};

/**
 * Workflow status mapping for parent order
 */
const SELLER_TO_WORKFLOW_MAP = {
  pending: "SELLER_PENDING",
  confirmed: "SELLER_ACCEPTED",
  packed: "PICKUP_READY", // Or stay in SELLER_ACCEPTED until ready
  ready_for_pickup: "PICKUP_READY",
  out_for_delivery: "OUT_FOR_DELIVERY",
  delivered: "DELIVERED",
  cancelled: "CANCELLED",
};

/**
 * Main service for Quick Commerce Order lifecycle
 */
/**
 * This seller's pickup OTP for the rider. Normally made when the seller marks Ready; the KOT prints and
 * the order card shows it earlier, so make it then (once). Same as Food's ensurePickupOtp.
 */
export const ensureSellerPickupOtp = async (orderMongoId, sellerId) => {
  const order = await QuickOrder.findById(orderMongoId).select('+pickupOtp orderStatus pickups').lean();
  if (!order) return '';
  const stop = (order.pickups || []).find((p) => String(p.restaurantId) === String(sellerId));
  const existing = stop ? stop.pickupOtp : order.pickupOtp;
  if (existing) return existing;
  if (/cancel|reject|deliver|picked/i.test(String(order.orderStatus || ''))) return '';
  const empty = { $in: ['', null] };
  // atomic: two tills asking at once get the same code, never two different ones
  await QuickOrder.updateOne(
    stop
      ? { _id: order._id, pickups: { $elemMatch: { restaurantId: stop.restaurantId, pickupOtp: empty } } }
      : { _id: order._id, pickupOtp: empty },
    stop
      ? { $set: { 'pickups.$.pickupOtp': generateFourDigitDeliveryOtp(), 'pickups.$.pickupOtpVerified': false } }
      : { $set: { pickupOtp: generateFourDigitDeliveryOtp(), pickupOtpVerified: false } },
    { timestamps: false },
  );
  const fresh = await QuickOrder.findById(order._id).select('+pickupOtp pickups').lean();
  const freshStop = (fresh?.pickups || []).find((p) => String(p.restaurantId) === String(sellerId));
  return (freshStop ? freshStop.pickupOtp : fresh?.pickupOtp) || '';
};

/** Seller asks for more preparation time (QC counterpart of Food's "need more time"). */
export const extendSellerPrepTime = async (sellerOrderRef, sellerId, addMinutes) => {
  const add = Number(addMinutes);
  const isId = mongoose.Types.ObjectId.isValid(sellerOrderRef);
  const sellerOrder = await SellerOrder.findOne({
    sellerId,
    $or: [...(isId ? [{ _id: sellerOrderRef }] : []), { orderId: sellerOrderRef }],
  });
  if (!sellerOrder) throw new NotFoundError('Seller order not found');
  const order = sellerOrder.parentOrderId
    ? await QuickOrder.findById(sellerOrder.parentOrderId)
    : await QuickOrder.findOne({ orderType: { $in: ['quick', 'mixed'] }, orderId: sellerOrder.orderId });
  if (!order) throw new NotFoundError('Order not found');

  const orderStatus = String(order.orderStatus || '').toLowerCase();
  const stop = (order.pickups || []).find((p) => String(p.restaurantId) === String(sellerId));
  const multi = Boolean(order.isMultiSeller) && (order.pickups || []).length > 1;
  const open =
    ['confirmed', 'packed', 'preparing'].includes(String(sellerOrder.status)) &&
    !/cancel|picked_up|reached_drop|delivered/.test(orderStatus) &&
    (multi
      ? !(stop && (stop.permanentlyDropped || ['ready', 'picked_up', 'cancelled'].includes(stop.status)))
      : orderStatus !== 'ready_for_pickup');
  if (!open) throw new ValidationError('Time can be added only after you accept and before the order is ready');

  const previous = Number(order.prepExtraMinutes) || 0;
  let delta;
  try {
    delta = applyPrepExtension(order, multi ? stop : undefined, add);
  } catch (err) {
    if (err.code) throw new ValidationError(err.message);
    throw err;
  }
  if (multi) order.markModified('pickups');
  // two taps (or two devices) at once must not overwrite each other
  order.$where = { prepExtraMinutes: previous === 0 ? { $in: [0, null] } : previous };
  try {
    await order.save();
  } catch (err) {
    if (err?.name === 'DocumentNotFoundError') throw new ValidationError('The order just changed. Please try again.');
    throw err;
  }

  const own = (multi && stop ? stop : order).prepExtraMinutes;
  const message =
    delta > 0 ? `Your order will take about ${delta} more minutes.` : delta < 0 ? `Good news: your order is ${-delta} minutes sooner.` : 'A store needs a little more time.';
  void emitQuickCommerceStatusUpdate(order, {
    sellerId,
    sellerStatus: sellerOrder.status,
    sellerWorkflowStatus: sellerOrder.workflowStatus,
    message,
  });
  if (delta !== 0) {
    const targets = [{ ownerType: 'USER', ownerId: order.userId }];
    if (order.dispatch?.deliveryPartnerId) targets.push({ ownerType: 'DELIVERY_PARTNER', ownerId: order.dispatch.deliveryPartnerId });
    void notifyOwnersSafely(targets, {
      title: delta > 0 ? 'Preparation needs a little longer ⏱️' : 'Order time updated ⏱️',
      body: message,
      data: { type: 'prep_time_update', orderId: String(order.orderId), orderMongoId: String(order._id), addedMinutes: String(add), delayMinutes: String(delta) },
    }).catch(() => {});
  }
  return {
    orderId: order.orderId,
    addedMinutes: add,
    totalExtraMinutes: own,
    remainingExtraMinutes: MAX_EXTRA_PREP_MINUTES - own,
    delayMinutes: delta,
    estimatedTime: order.estimatedTime ?? null,
    deliveryTime: order.deliveryTime || '',
  };
};

export const updateSellerOrderStatus = async (sellerOrderId, sellerId, nextStatus, reason = '') => {
  const isId = mongoose.Types.ObjectId.isValid(sellerOrderId);
  const sellerOrder = await SellerOrder.findOne({
    sellerId,
    $or: [
      ...(isId ? [{ _id: sellerOrderId }] : []),
      { orderId: sellerOrderId }
    ]
  });
  if (!sellerOrder) throw new NotFoundError('Seller order not found');

  const parentOrder = sellerOrder.parentOrderId
    ? await QuickOrder.findById(sellerOrder.parentOrderId).select('+pickupOtp')
    : await QuickOrder.findOne({
        orderType: { $in: ['quick', 'mixed'] },
        orderId: sellerOrder.orderId,
      }).select('+pickupOtp');

  if (parentOrder && !isQuickOrderVisibleToSeller(parentOrder)) {
    throw new ValidationError('Payment is not completed for this order yet');
  }

  const currentStatus = sellerOrder.status;
  if (currentStatus === nextStatus) return sellerOrder;

  if (nextStatus === 'cancelled' && !String(reason || '').trim()) {
    throw new ValidationError('Cancellation reason is required');
  }
  // A cancel here refunds the customer: never after the rider has the parcel or it is already closed.
  if (
    nextStatus === 'cancelled' &&
    (['out_for_delivery', 'delivered', 'cancelled'].includes(String(currentStatus)) ||
      ['picked_up', 'delivered'].includes(String(parentOrder?.orderStatus)) ||
      String(parentOrder?.orderStatus || '').startsWith('cancelled'))
  ) {
    throw new ValidationError('This order can no longer be cancelled');
  }

  // 1. Update SellerOrder
  sellerOrder.status = nextStatus;
  sellerOrder.workflowStatus = SELLER_TO_WORKFLOW_MAP[nextStatus] || sellerOrder.workflowStatus;
  if (nextStatus === 'delivered') sellerOrder.deliveredAt = new Date();
  if (nextStatus === 'cancelled' && reason) {
    sellerOrder.cancellationReason = reason;
  }
  await sellerOrder.save();

  // 1b. Earnings credit: create/upsert an "Order Payment" transaction once delivered.
  // This is idempotent (unique by sellerId + orderId + type).
  if (nextStatus === 'delivered') {
    const baseReceivable = resolveSellerReceivable(sellerOrder?.pricing);
    // Legacy SellerOrder rows might have product earnings only (packingFee not stored).
    // At delivery-time we allocate parent order packing fee (100% seller share).
    const packingFeeStored = Number(sellerOrder?.pricing?.packingFee || 0);
    let receivable = baseReceivable;
    if (!(packingFeeStored > 0) && parentOrder) {
      const parentPackingFee = Number(parentOrder?.pricing?.packagingFee || 0);
      const parentSubtotal = Number(parentOrder?.pricing?.subtotal || 0);
      const sellerSubtotal = Number(sellerOrder?.pricing?.subtotal || 0);

      const allocatedPackingFee =
        parentSubtotal > 0
          ? Number(((parentPackingFee * sellerSubtotal) / parentSubtotal).toFixed(2))
          : parentPackingFee;

      receivable = baseReceivable + allocatedPackingFee;
    }

    if (receivable > 0) {
      try {
        await SellerTransaction.findOneAndUpdate(
          { sellerId, type: 'Order Payment', orderId: sellerOrder.orderId },
          {
            $set: {
              amount: receivable,
              status: 'Settled',
              reference: sellerOrder.orderId,
              customer: sellerOrder?.customer?.name || 'Customer',
            },
            $setOnInsert: {
              sellerId,
              type: 'Order Payment',
              orderId: sellerOrder.orderId,
              reason: '',
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true },
        );
      } catch (err) {
        logger.error(
          `[QuickEarnings] Failed to upsert seller transaction for ${sellerOrder.orderId}: ${err?.message || err}`,
        );
      }
    }
  }

  // 2. Sync Parent Order
  let generatedPickupOtp = null;
  if (parentOrder) {
    const isMultiStore = Boolean(parentOrder.isMultiSeller) && (parentOrder.pickups || []).length > 1;

    // One store of a multi-store order backs out: the others carry on (partial refund), unless it was the last.
    if (isMultiStore && nextStatus === 'cancelled') {
      const dropped = await dropSellerFromQuickOrder(parentOrder, sellerId, sellerOrder, reason);
      if (!dropped.fullyCancelled) {
        pushStatusHistory(parentOrder, {
          byRole: 'SELLER',
          byId: sellerId,
          from: parentOrder.orderStatus,
          to: parentOrder.orderStatus,
          note: `Store removed from the order${reason ? `: ${reason}` : ''}`,
        });
        const aggregate = aggregateFromPickups(parentOrder);
        if (isStatusAdvance(parentOrder.orderStatus, aggregate)) parentOrder.orderStatus = aggregate;
        await parentOrder.save();
        void emitQuickCommerceStatusUpdate(parentOrder, {
          message: 'One store could not fulfil its part of the order. The rest continues.',
          sellerId,
        });
        return sellerOrder;
      }
    }

    let parentNextStatus = SELLER_TO_PARENT_STATUS_MAP[nextStatus];
    // Generated once, shown to the seller only — never exposed to the rider until they submit it
    // back for verification (same rule as Food's restaurant pickup OTP).
    if (isMultiStore && SELLER_TO_PICKUP_STATUS_MAP[nextStatus]) {
      const stop = parentOrder.pickups.find((p) => String(p.restaurantId) === String(sellerId));
      if (stop && !stop.permanentlyDropped) {
        stop.status = SELLER_TO_PICKUP_STATUS_MAP[nextStatus];
        if (stop.status === 'ready') {
          stop.readyAt = stop.readyAt || new Date();
          if (!stop.pickupOtp) {
            stop.pickupOtp = generateFourDigitDeliveryOtp();
            stop.pickupOtpVerified = false;
            generatedPickupOtp = stop.pickupOtp;
          }
        }
        parentOrder.markModified('pickups');
      }
      parentNextStatus = aggregateFromPickups(parentOrder);
    } else if (!isMultiStore && nextStatus === 'ready_for_pickup' && !parentOrder.pickupOtp) {
      parentOrder.pickupOtp = generateFourDigitDeliveryOtp();
      parentOrder.pickupOtpVerified = false;
      generatedPickupOtp = parentOrder.pickupOtp;
    }
    const fromStatus = parentOrder.orderStatus;

    if (parentNextStatus) {
      const fromStatus = parentOrder.orderStatus;
      // Rider-first dispatch means the rider can already be ahead of the shop (accepted, even
      // picked up) while the seller is still working through its own steps. Only ever move the
      // parent order forward, or a late seller tap would drag a collected order back to
      // "ready for pickup". Cancellations still pass: isStatusAdvance treats them as advances.
      const shouldUpdateParentStatus = isStatusAdvance(fromStatus, parentNextStatus);

      if (shouldUpdateParentStatus) {
        parentOrder.orderStatus = parentNextStatus;
        parentOrder.workflowStatus =
          SELLER_TO_WORKFLOW_MAP[nextStatus] || parentOrder.workflowStatus;
      }

      pushStatusHistory(parentOrder, {
        byRole: 'SELLER',
        byId: sellerId,
        from: fromStatus,
        to: parentOrder.orderStatus,
        note: reason ? `Seller cancelled order: ${reason}` : (parentOrder.orderType === 'mixed' 
          ? `Seller updated mixed-order leg to ${nextStatus}`
          : `Seller updated status to ${nextStatus}`),
      });

      // If cancelled -> handle refund and stock restore
      if (nextStatus === 'cancelled') {
        const refundResult = await handleSellerOrderCancellation(parentOrder, reason);
        // The store backed out: free the rider and close any unanswered offer cards.
        await releaseRidersForCancelledQuickOrder(parentOrder, {
          message: `Order #${parentOrder.orderId} was cancelled by the store.`,
        }).catch((err) => logger.warn(`[QuickDispatch] rider release after seller cancel failed: ${err.message}`));
        void emitQuickCommerceStatusUpdate(parentOrder, {
          message: refundResult?.message || 'Order cancelled by the store.',
          sellerId,
          sellerStatus: sellerOrder.status,
          sellerWorkflowStatus: sellerOrder.workflowStatus,
        });
      } else {
        void emitQuickCommerceStatusUpdate(parentOrder, {
          sellerId,
          sellerStatus: sellerOrder.status,
          sellerWorkflowStatus: sellerOrder.workflowStatus,
        });
      }

      await parentOrder.save();

      // Pickup OTP — seller-only, separate from the generic seller/customer/rider status
      // broadcast above so it never ends up in a shared payload.
      if (generatedPickupOtp) {
        void notifyOwnerSafely(
          { ownerType: 'SELLER', ownerId: sellerId },
          {
            title: 'Pickup OTP',
            body: `Share this code with the rider when they collect order #${parentOrder.orderId}: ${generatedPickupOtp}`,
            data: {
              type: 'pickup_otp',
              orderId: String(parentOrder.orderId),
              orderMongoId: String(parentOrder._id),
              pickupOtp: generatedPickupOtp,
            },
          },
        ).catch((err) => logger.warn(`[QuickOrder] pickup OTP push failed: ${err?.message || err}`));
      }

      // Handle Side Effects (Post-Save to avoid race conditions)
      const isAcceptedStatus = ['confirmed', 'preparing', 'packed', 'ready_for_pickup', 'out_for_delivery'].includes(nextStatus);
      const isDispatchUnassigned = !parentOrder.dispatch?.status || parentOrder.dispatch.status === 'unassigned';

      if (isAcceptedStatus && isDispatchUnassigned) {
        logger.info(`[QuickDispatch] Triggering dispatch for order ${parentOrder.orderId} (Status: ${nextStatus})`);
        void triggerQuickOrderDispatch(parentOrder._id, sellerId).catch((err) =>
          logger.error(`[QuickDispatch] Trigger failed: ${err.message}`),
        );
      }

      if (nextStatus === 'ready_for_pickup') {
        const assignedId = parentOrder.dispatch?.deliveryPartnerId;
        const io = getIO();
        if (assignedId && io) {
          // QC-shaped payload (carries orderKind), so the rider app treats it as a quick job.
          const { buildQuickOfferPayload } = await import('./quickDispatch.service.js');
          io.to(rooms.delivery(String(assignedId))).emit('order_ready', buildQuickOfferPayload(parentOrder));
        }
      }

      // FCM Notification to User
      const isCancelledUpdate = nextStatus === 'cancelled';
      await notifyOwnerSafely(
        { ownerType: 'USER', ownerId: parentOrder.userId },
        {
          title: isCancelledUpdate ? 'Order Cancelled' : `Order Update: ${nextStatus.replace(/_/g, ' ')}`,
          body: isCancelledUpdate
            ? `Your order #${parentOrder.orderId} was cancelled by the store. Any prepaid amount will be refunded to your Buddy wallet.`
            : `Your order #${parentOrder.orderId} from ${sellerOrder.items?.[0]?.name || 'the store'} is now ${nextStatus.replace(/_/g, ' ')}.`,
          data: {
            type: 'order_status_update',
            orderId: parentOrder.orderId,
            orderMongoId: parentOrder._id.toString(),
          }
        }
      );
    }
  }

  if (generatedPickupOtp) {
    const plain = sellerOrder.toObject ? sellerOrder.toObject() : sellerOrder;
    return { ...plain, pickupOtp: generatedPickupOtp, pickupOtpVerified: false };
  }
  return sellerOrder;
};

const handleSellerOrderCancellation = async (parentOrder, reason = '') => {
  const refundResult = await processQuickOrderRefund(parentOrder, {
    refundTo: 'gateway',
    cancelledBy: 'seller',
    reason,
  });

  await restoreQuickOrderStockOnce(parentOrder);

  try {
    await restoreSellerCouponUsageForOrder(parentOrder);
  } catch (couponRestoreErr) {
    logger.warn(
      `Quick seller-cancel coupon restore failed for ${parentOrder.orderId}: ${couponRestoreErr?.message || couponRestoreErr}`,
    );
  }

  try {
    await foodTransactionService.updateTransactionStatus(
      parentOrder._id,
      'cancelled_by_restaurant',
      {
        status:
          parentOrder.payment?.status === 'refunded'
            ? 'refunded'
            : String(parentOrder.payment?.status || '').toLowerCase() === 'paid'
              ? 'captured'
              : 'failed',
        note: reason ? `Cancelled by seller: ${reason}` : 'Cancelled by seller',
        recordedByRole: 'SELLER',
      },
    );
  } catch (err) {
    logger.error(`Transaction update failed for Quick Order ${parentOrder.orderId}:`, err);
  }

  return refundResult;
};

export const syncSellerOrderFromDelivery = async (parentOrderId, deliveryStatus) => {
  const nextSellerStatus = deliveryStatus === 'picked_up' ? 'out_for_delivery' : (deliveryStatus === 'delivered' ? 'delivered' : null);
  if (!nextSellerStatus) return;

  const deliveredStamp = nextSellerStatus === 'delivered' ? new Date() : null;

  const parent = await QuickOrder.findById(parentOrderId).select('_id orderId').lean();
  if (!parent) return;

  // Backward compatibility: older quick seller orders were created without parentOrderId.
  // Sync by parentOrderId (new) OR by orderId (old), and backfill parentOrderId where missing.
  const syncResults = await Promise.all([
    SellerOrder.find({
      $or: [
        { parentOrderId },
        { orderId: parent.orderId, $or: [{ parentOrderId: null }, { parentOrderId: { $exists: false } }] }
      ]
    }),
    SellerOrder.updateMany(
      { parentOrderId },
      {
        $set: {
          status: nextSellerStatus,
          workflowStatus: SELLER_TO_WORKFLOW_MAP[nextSellerStatus],
          ...(deliveredStamp ? { deliveredAt: deliveredStamp } : {}),
        },
      },
    ),
    SellerOrder.updateMany(
      { orderId: parent.orderId, $or: [{ parentOrderId: null }, { parentOrderId: { $exists: false } }] },
      {
        $set: {
          parentOrderId: parent._id,
          status: nextSellerStatus,
          workflowStatus: SELLER_TO_WORKFLOW_MAP[nextSellerStatus],
          ...(deliveredStamp ? { deliveredAt: deliveredStamp } : {}),
        },
      },
    ),
  ]);

  // If delivered -> Ensure earnings are credited for each affected seller leg
  if (nextSellerStatus === 'delivered') {
    const affectedSellerOrders = syncResults[0] || [];
    for (const so of affectedSellerOrders) {
      const receivable = resolveSellerReceivable(so?.pricing);

      if (receivable > 0) {
        try {
          await SellerTransaction.findOneAndUpdate(
            { sellerId: so.sellerId, type: 'Order Payment', orderId: so.orderId },
            {
              $set: {
                amount: receivable,
                status: 'Settled',
                reference: so.orderId,
                customer: so?.customer?.name || 'Customer',
              },
              $setOnInsert: {
                sellerId: so.sellerId,
                type: 'Order Payment',
                orderId: so.orderId,
                reason: '',
              },
            },
            { upsert: true, new: true, setDefaultsOnInsert: true },
          );
        } catch (err) {
          logger.error(
            `[QuickEarningsSync] Failed to upsert seller transaction for ${so.orderId}: ${err?.message || err}`,
          );
        }
      }
    }
  }
};

export const triggerQuickOrderDispatch = async (parentOrderId, sellerId) => {
  try {
    logger.info(`[QuickDispatch] Delegating dispatch for order ${parentOrderId} to unified engine`);
    await dispatchQuickOrder(parentOrderId, { attempt: 1 });
  } catch (error) {
    logger.error(`[QuickDispatch] Delegation failed for order ${parentOrderId}: ${error.message}`);
  }
};

export const getSellerLocation = (seller) => {
  if (Array.isArray(seller?.location?.coordinates) && seller.location.coordinates.length === 2) {
    return { lat: Number(seller.location.coordinates[1]), lng: Number(seller.location.coordinates[0]) };
  }
  if (Number.isFinite(Number(seller?.location?.latitude)) && Number.isFinite(Number(seller?.location?.longitude))) {
    return { lat: Number(seller.location.latitude), lng: Number(seller.location.longitude) };
  }
  return null;
};

export const getOrderAddressPoint = (order) => {
  // FoodOrder/QuickOrder schema uses deliveryAddress.location.coordinates [lng, lat]
  if (order?.deliveryAddress?.location?.coordinates?.length === 2) {
    const [lng, lat] = order.deliveryAddress.location.coordinates;
    return { lat, lng };
  }
  // Fallback for address.location.lat/lng
  const lat = Number(order?.address?.location?.lat || order?.location?.lat);
  const lng = Number(order?.address?.location?.lng || order?.location?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  return null;
};

export const listNearbyOnlineDeliveryPartnersByCoords = async (origin, { maxKm = 15, limit = 10 } = {}) => {
  if (!origin?.lat || !origin?.lng) return [];

  const onlinePartners = await FoodDeliveryPartner.find({
    availabilityStatus: "online",
    status: { $in: process.env.NODE_ENV === "production" ? ["approved"] : ["approved", "pending"] },
  })
    .select("_id name phone status lastLat lastLng")
    .lean();
  const STALE_GPS_MS = 10 * 60 * 1000;
  const candidates = onlinePartners
    .map((partner) => {
      const lat = Number(partner.lastLat);
      const lng = Number(partner.lastLng);
      const isStale = partner.lastLocationAt && Date.now() - new Date(partner.lastLocationAt).getTime() > STALE_GPS_MS;

      if (!Number.isFinite(lat) || !Number.isFinite(lng) || isStale) {
        return {
          partnerId: partner._id,
          distanceKm: null,
          score: Number.MAX_SAFE_INTEGER,
          name: partner.name || "Delivery Partner",
          phone: partner.phone || "",
        };
      }

      return {
        partnerId: partner._id,
        lat,
        lng,
        name: partner.name || "Delivery Partner",
        phone: partner.phone || "",
      };
    })
    .filter((partner) => partner.lat != null && partner.lng != null);

  const scored = await scorePointsByRoadDistance(origin, candidates, { maxKm });
  return scored
    .slice(0, limit)
    .map((partner) => ({
      partnerId: partner.partnerId,
      distanceKm: partner.distanceKm,
      score: partner.distanceKm,
      name: partner.name || "Delivery Partner",
      phone: partner.phone || "",
    }));
};
