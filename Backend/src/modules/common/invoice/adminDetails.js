/**
 * Everything the admin copy adds below the invoice: the full record of an order or trip.
 * No database here. OTPs and payment signatures are never printed.
 * The customer copy must not call any of this.
 */
import { formatDateTime, money } from './invoicePdf.js';

const num = (v) => Number(v) || 0;
const has = (v) => v !== undefined && v !== null && v !== '' && v !== false;
const nice = (v) => String(v || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const when = (d) => (d ? formatDateTime(d) : '');
const join = (...parts) => parts.filter(Boolean).join(' | ');

/** A two column section; rows without a value are left out, and an empty section is dropped by the renderer. */
const section = (title, pairs) => ({
  title,
  columns: [{ label: 'Field', w: 32 }, { label: 'Details', w: 68 }],
  rows: pairs.filter(([, v]) => has(v)).map(([k, v]) => [k, String(v)]),
});

const person = (p) => (p ? join(p.name, p.phone, p.email) : '');
const rider = (p) => (p ? join(p.name, p.phone, join(p.vehicleName || p.vehicleModel || p.vehicleType, p.vehicleNumber)) : '');

/**
 * @param order    stored Food or Marketplace order
 * @param parties  { customer, vendors: [{ name, owner, phone, email }], riders: Map id -> partner }
 */
export const orderDetails = (order, { customer, vendors = [], riders = new Map() } = {}, symbol = '₹') => {
  const p = order.pricing || {};
  const b = p.deliveryFeeBreakdown || {};
  const pay = order.payment || {};
  const refund = pay.refund || {};
  const d = order.dispatch || {};
  const amount = (v) => (num(v) ? money(v, symbol) : '');
  const riderText = (id) => (id ? rider(riders.get(String(id))) || String(id) : '');
  const ratings = order.ratings || {};
  const stars = (r) => (r?.rating ? join(`${r.rating} / 5`, r.comment) : '');

  const history = [
    ...(order.statusHistory || []).map((h) => ({
      at: h.at,
      what: h.from ? `${nice(h.from)} -> ${nice(h.to)}` : nice(h.to),
      by: nice(String(h.byRole || '').toLowerCase()),
      note: h.note,
    })),
    ...(d.assignmentHistory || []).map((h) => ({
      at: h.at,
      what: h.action === 'reassigned' ? `Rider changed: ${h.fromPartnerName || '-'} -> ${h.toPartnerName || '-'}` : `Rider assigned: ${h.toPartnerName || '-'}`,
      by: nice(String(h.byRole || '').toLowerCase()),
      note: h.note,
    })),
  ].sort((x, y) => new Date(x.at) - new Date(y.at));

  return [
    section('FULL ORDER DETAILS (ADMIN COPY ONLY)', [
      ['Order status', nice(order.orderStatus)],
      ['Placed at', when(order.createdAt)],
      ['Scheduled for', when(order.scheduledAt)],
      ['Delivery option', join(order.deliveryOption, order.deliveryTime)],
      ['Delivery instructions', order.deliveryInstructions],
      ['Note for store', join(order.note, order.restaurantNote)],
      ['Cancelled by', nice(order.cancelledBy)],
      ['Cancellation reason', order.cancellationReason || order.cancelReason],
    ]),
    section('CONTACTS', [
      ['Customer', person(customer)],
      ['Delivery address phone', order.deliveryAddress?.phone],
      ...vendors.map((v) => [`Store: ${v.name || '-'}`, join(v.owner, v.phone, v.email)]),
    ]),
    section('DELIVERY PARTNER', [
      ['Rider', riderText(d.deliveryPartnerId)],
      ['Second rider', riderText(d.sharedPartnerId)],
      ...(order.dispatchPlan?.legs || []).map((l, i) => [`Leg ${i + 1} (${l.sourceName || 'store'})`, riderText(l.deliveryPartnerId)]),
      ['Dispatch status', nice(d.status)],
      ['Assigned at', when(d.assignedAt)],
      ['Accepted at', when(d.acceptedAt)],
      ['Reached store at', when(order.deliveryState?.reachedPickupAt)],
      ['Picked up at', when(order.deliveryState?.pickedUpAt)],
      ['Reached customer at', when(order.deliveryState?.reachedDropAt)],
      ['Delivered at', when(order.deliveryState?.deliveredAt)],
      ...(order.pickups || []).map((x) => [`Bill photo (${x.restaurantName || 'store'})`, x.billImageUrl]),
      ['Delivery proof photo', order.deliveryVerification?.dropProof?.imageUrl],
    ]),
    {
      title: 'TIMELINE',
      columns: [{ label: 'Time', w: 24 }, { label: 'Change', w: 38 }, { label: 'By', w: 14 }, { label: 'Note', w: 24 }],
      rows: history.map((h) => [when(h.at) || '-', h.what || '-', h.by || '-', h.note || '-']),
    },
    section('PAYMENT RECORD', [
      ['Method', nice(pay.method)],
      ['Status', nice(pay.status)],
      ['Amount due', amount(pay.amountDue)],
      ['Paid from wallet', amount(pay.walletAmount)],
      ['Paid online', amount(pay.onlineAmount)],
      ['Razorpay order ID', pay.razorpay?.orderId],
      ['Razorpay payment ID', pay.razorpay?.paymentId],
      ['Failure reason', pay.failureReason],
      ['COD cash collected', pay.cod?.enabled ? amount(pay.cod.collectedAmount) : ''],
      ['COD collected at', when(pay.cod?.collectedAt)],
      ['Refund status', refund.status && refund.status !== 'none' ? nice(refund.status) : ''],
      ['Refund amount', amount(refund.amount)],
      ['Refund ID', refund.refundId],
      ['Refunded at', when(refund.processedAt)],
    ]),
    section('CHARGE BREAKUP (INTERNAL)', [
      ['Distance', num(b.distanceKm ?? p.deliveryDistanceKm) ? `${num(b.distanceKm ?? p.deliveryDistanceKm)} km` : ''],
      ['Base delivery fee', amount(b.baseFee)],
      ['Peak hour charge', num(b.peakHourCharge) ? join(money(b.peakHourCharge, symbol), b.peakHourRuleName) : ''],
      ['Delivery speed adjustment', num(b.speedFeeModifier) ? money(b.speedFeeModifier, symbol) : ''],
      ['Rider fee', amount(b.riderFee ?? order.riderEarning)],
      ['Delivery discount', amount(p.deliveryDiscount)],
      ['Subsidy borne by platform', amount(p.platformSubsidy)],
      ['Restaurant commission', amount(p.restaurantCommission)],
      ['Coupon', p.couponCode ? join(p.couponCode, p.couponCreatedBy && `by ${p.couponCreatedBy}`) : ''],
      ...(order.restaurantSettlement || []).flatMap((s) => [
        [`${s.restaurantName || 'Restaurant'}: food amount`, amount(s.foodAmount)],
        ...(s.commissionLines || []).map((l) => [
          `Commission: ${l.name}${l.quantity ? ` x${l.quantity}` : ''} (${l.type === 'amount' ? money(l.value, symbol) : `${l.value}%`})`,
          money(l.commission, symbol),
        ]),
        [`${s.restaurantName || 'Restaurant'}: GST on commission`, amount(s.commissionGST)],
        [`${s.restaurantName || 'Restaurant'}: coupon borne`, amount(s.couponDiscount)],
      ]),
    ]),
    section('RATINGS', [
      ['Restaurant / store', stars(ratings.restaurant)],
      ['Delivery partner', stars(ratings.deliveryPartner)],
      ...(ratings.items || []).map((r) => [`Item: ${r.name || '-'}`, stars(r)]),
    ]),
  ];
};

/** @param ride stored ride with userId / driverId populated */
export const rideDetails = (ride, symbol = '₹') => {
  const amount = (v) => (num(v) ? money(v, symbol) : '');
  const isParcel = String(ride.serviceType || '').toLowerCase() === 'parcel';
  const parcel = ride.parcel || {};
  const inter = ride.intercity || {};
  const snap = ride.pricingSnapshot || {};
  const customer = ride.userId || {};
  const driver = ride.driverId || {};

  return [
    section('FULL TRIP DETAILS (ADMIN COPY ONLY)', [
      ['Trip status', nice(ride.status)],
      ['Live status', nice(ride.liveStatus)],
      ['Booked via', nice(ride.bookingSource)],
      ['Booking mode', nice(ride.bookingMode)],
      ['Booked at', when(ride.createdAt)],
      ['Scheduled for', when(ride.scheduledAt)],
      ['Accepted at', when(ride.acceptedAt)],
      ['Driver arrived at', when(ride.arrivedAt)],
      ['Started at', when(ride.startedAt)],
      ['Completed at', when(ride.completedAt)],
      ['Cancelled at', when(ride.cancelledAt)],
      ['Cancelled by', nice(ride.cancelledBy)],
      ['Cancellation reason', ride.cancelReason],
    ]),
    section('CONTACTS', [
      ['Customer', join(customer.name, customer.phone || customer.mobile, customer.email)],
      ['Driver', join(driver.name, driver.phone || driver.mobile, join(driver.vehicleModel, driver.vehicleNumber))],
    ]),
    ...(isParcel
      ? [section('PARCEL', [
        ['Category', join(parcel.category, parcel.goodsTypeFor)],
        ['Weight', parcel.weight],
        ['Description', parcel.description],
        ['Sender', join(parcel.senderName, parcel.senderMobile)],
        ['Receiver', join(parcel.receiverName, parcel.receiverMobile)],
        ['Cash paid by', nice(parcel.cashPayer)],
        ['Instructions', parcel.instructions],
        ...(parcel.pickupStops || []).map((s, i) => [`Pickup ${i + 1}`, join(nice(s.status), s.address, s.contactName, s.contactMobile, s.instructions)]),
        ['Pickup proof photo', parcel.pickupProof?.url],
        ['Delivery proof photo', parcel.deliveryProof?.url],
      ])]
      : []),
    section('OUTSTATION', inter.fromCity || inter.toCity
      ? [
        ['Route', join(inter.fromCity, inter.toCity)],
        ['Trip type', inter.tripType],
        ['Travel date', inter.travelDate],
        ['Return date', inter.returnDate],
        ['Passengers', inter.passengers],
        ['Vehicle', inter.vehicleName],
      ]
      : []),
    section('FARE & SETTLEMENT RECORD', [
      ['Fare', amount(ride.fare)],
      ['Base fare', amount(ride.baseFare)],
      ['Waiting', num(ride.waitingCharge) ? join(money(ride.waitingCharge, symbol), `${num(ride.waitingMinutes)} mins`) : ''],
      ['Platform fee', amount(snap.rider_platform_fee)],
      ['Surge', num(ride.surge?.multiplier) > 1 ? `${ride.surge.multiplier}x` : ''],
      ['Promo', ride.promo?.code ? join(ride.promo.code, amount(ride.promo.discount_amount)) : ''],
      ['Commission', amount(ride.commissionAmount)],
      ['Driver earnings', amount(ride.driverEarnings)],
      ['Collected via', nice(ride.collectedVia)],
      ['Cash collected at', when(ride.cashCollectedAt)],
      ['Wallet settled at', when(ride.walletSettledAt)],
    ]),
    section('RATING', [
      ['Customer rating', ride.feedback?.rating ? join(`${ride.feedback.rating} / 5`, ride.feedback.comment) : ''],
      ['Tip', amount(ride.feedback?.tipAmount)],
    ]),
  ];
};
