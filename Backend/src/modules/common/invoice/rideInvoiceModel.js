/**
 * A taxi ride or parcel in the shared invoice layout. No database here.
 * `model` is what taxi/services/invoiceService.buildInvoiceModel returns.
 */
import { formatDate, formatDateTime, formatTime, money, platformTaxIds, taxLines } from './invoicePdf.js';
import { rideDetails } from './adminDetails.js';

const round = (v) => Math.round(v * 100) / 100;

/** "..., Madhya Pradesh 450001, India" -> "Madhya Pradesh" */
export const stateFromAddress = (address) => {
  const parts = String(address || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1 && /^india$/i.test(parts.at(-1))) parts.pop();
  return parts.length > 1 ? parts.at(-1).replace(/\b\d{6}\b/, '').trim() : '';
};

export const buildRideLayout = (model) => {
  const { trip, fare, payment } = model;
  const symbol = fare.symbol;
  const tax = Number(model.serviceTax) || 0;
  const sac = trip.isParcel ? '996812' : '996412';

  const charges = [
    ['Platform Convenience Fee', '998599', fare.platformFee],
    [`Waiting Charges${fare.waitingMinutes ? ` (${fare.waitingMinutes} mins)` : ''}`, sac, fare.waitingCharge],
    ['Airport / Toll Parking Fee', sac, fare.airportFee],
  ].filter(([, , amount]) => amount > 0);
  const fees = round(charges.reduce((s, c) => s + c[2], 0));

  // The stored fare is what was charged; the travel part is what remains of it.
  const travel = Math.max(0, round(fare.tripFare + fare.discountAmount - fees - tax));
  const base = fare.baseFare > 0 && fare.baseFare < travel ? fare.baseFare : travel;
  const gst = tax > 0 && travel > 0 ? `${Math.round((tax / travel) * 1000) / 10}%` : '-';
  const category = trip.isParcel ? 'Parcel Delivery' : 'Passenger Ride';
  const details = [
    `Pickup: ${trip.pickup}`,
    `Drop: ${trip.drop}`,
    [
      `Vehicle: ${trip.vehicleName}${trip.vehicleNumber !== '-' ? ` (${trip.vehicleNumber})` : ''}`,
      trip.distanceKm > 0 && `${trip.distanceKm} km`,
      trip.durationMins > 0 && `${trip.durationMins} mins`,
      fare.surgeMultiplier > 1 && `${fare.surgeMultiplier}x surge applied`,
    ].filter(Boolean).join('  |  '),
  ];
  const rows = [['1', [category, `(${trip.serviceType})`], [trip.isParcel ? 'Delivery fare' : 'Ride fare', ...details], sac, '1', money(base, symbol), gst, money(base, symbol)]];
  if (round(travel - base) > 0) {
    const extra = round(travel - base);
    rows.push(['2', category, 'Distance & travel charges', sac, '1', money(extra, symbol), gst, money(extra, symbol)]);
  }

  const cod = payment?.cod;
  // Only the admin can print a trip that is not completed.
  const status = String(model.ride?.status || 'completed').toLowerCase();
  const paid = status === 'completed' && (!cod || payment.status === 'paid');
  const paymentRows = [
    ['Payment Status', paid ? 'PAID' : status === 'completed' ? 'CASH ON DELIVERY' : status === 'cancelled' ? 'CANCELLED' : 'PENDING'],
    ['Payment Mode', payment?.detail || trip.paymentMethod || '-'],
    ['Transaction Ref ID', payment?.reference || '-'],
    [trip.isParcel ? 'Delivered At' : 'Completed At', formatDateTime(model.completedAt)],
  ];
  if (cod?.advance > 0) {
    paymentRows.push(['Advance Paid', money(cod.advance, symbol)]);
    paymentRows.push([paid ? 'Balance Paid in Cash' : 'Balance Due in Cash', money(cod.balance, symbol)]);
  }
  if (cod?.refunded > 0) paymentRows.push(['Advance Refunded', money(cod.refunded, symbol)]);

  const state = stateFromAddress(trip.pickup);
  const grand = fare.total;
  return {
    symbol,
    company: { ...model.company, ...platformTaxIds(model.company) },
    orderType: trip.isParcel ? 'Parcel Delivery' : 'Taxi Ride',
    meta: [
      ['Invoice No.', model.invoiceNumber || '-'],
      ['Invoice Date', model.invoiceDate],
      [trip.isParcel ? 'App Order ID' : 'Trip ID', model.orderId || '-'],
      [trip.isParcel ? 'Order Time' : 'Booking Time', model.bookedAt ? `${formatDate(model.bookedAt)}, ${formatTime(model.bookedAt)}` : '-'],
      ['Place of Supply', state || '-'],
    ],
    customer: {
      name: trip.customerName,
      lines: [
        `Phone: ${trip.customerPhone}`,
        trip.customerEmail && `Email: ${trip.customerEmail}`,
        'Customer GSTIN (B2B): N/A',
        `Pickup: ${trip.pickup}`,
      ].filter(Boolean),
    },
    suppliersTitle: 'SERVICE PROVIDED BY (CAPTAIN)',
    suppliers: [{
      name: trip.driverName,
      category: trip.isParcel ? 'Delivery Partner' : 'Driver',
      lines: [
        `Vehicle: ${trip.vehicleName}`,
        `Vehicle No.: ${trip.vehicleNumber}`,
        `Phone: ${trip.driverPhone}`,
      ],
    }],
    tables: [
      {
        title: '1. TRIP SUMMARY',
        dark: true,
        columns: [
          { label: '#', w: 4 },
          { label: 'Service / Category', w: 16 },
          { label: 'Trip Details', w: 34 },
          { label: 'SAC', w: 9 },
          { label: 'Qty', w: 6, align: 'right' },
          { label: 'Rate', w: 12, align: 'right' },
          { label: 'GST %', w: 8, align: 'right' },
          { label: 'Total', w: 13, align: 'right' },
        ],
        rows,
      },
      {
        title: '2. PLATFORM SERVICE CHARGES',
        columns: [
          { label: 'Service Description', w: 52 },
          { label: 'SAC Code', w: 14 },
          { label: 'Base Fee', w: 13, align: 'right' },
          { label: 'GST %', w: 8, align: 'right' },
          { label: 'Amount', w: 13, align: 'right' },
        ],
        rows: charges.map(([label, code, amount]) => [label, code, money(amount, symbol), '-', money(amount, symbol)]),
      },
    ],
    payment: paymentRows,
    totals: [
      ['Trip Charges (Excl. Tax)', money(travel, symbol)],
      ['Platform, Waiting & Airport Fees', money(fees, symbol)],
      ...(fare.discountAmount > 0
        ? [[`Promo / Coupon Discount${fare.promoCode ? ` (${fare.promoCode})` : ''}`, `- ${money(fare.discountAmount, symbol)}`]]
        : []),
      ...taxLines(tax, state, state).map(([l, v]) => [l, money(v, symbol)]),
      ...(fare.tipAmount > 0 ? [['Captain Tip', money(fare.tipAmount, symbol)]] : []),
    ],
    grand: [status === 'cancelled' ? 'Trip Fare (Cancelled)' : paid ? 'Grand Total Paid' : 'Grand Total', grand],
    notes: [
      `This invoice is for the ${trip.isParcel ? 'parcel delivery' : 'trip'} described above.`,
      'This is a computer-generated invoice and needs no physical signature.',
    ],
    details: !model.forCustomer && model.ride ? rideDetails(model.ride, symbol) : [],
    // The customer's own copy never shows the driver's earnings or our commission.
    // Shares are estimates until the trip is completed, so they are printed only then.
    settlement: model.forCustomer || status !== 'completed' ? null : [
      ["Captain's share (net earnings)", model.settlement?.driverEarnings || 0],
      ['Platform / admin commission', model.settlement?.commission || 0],
    ],
  };
};
