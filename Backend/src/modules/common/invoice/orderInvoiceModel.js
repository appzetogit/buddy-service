/**
 * Turns a stored Food or Marketplace order into the invoice model. No database here.
 * Every amount comes from the order as it was charged; nothing is recalculated.
 */
import { FONTS, formatDate, formatDateTime, formatTime, money, platformTaxIds, taxLines } from './invoicePdf.js';
import { orderDetails } from './adminDetails.js';

const num = (v) => Number(v) || 0;
const round = (v) => Math.round(v * 100) / 100;
const pct = (rate) => (rate > 0 ? `${Math.round(rate * 10) / 10}%` : '-');

const PAY_LABEL = {
  razorpay: 'Online (UPI / Card)',
  razorpay_qr: 'Online (UPI QR)',
  wallet: 'Wallet',
  cash: 'Cash on delivery',
};

/** How the order was paid, as the customer would say it. */
export const paymentLabel = (payment = {}) => {
  if (num(payment.walletAmount) > 0 && num(payment.onlineAmount) > 0) return 'Wallet + Online (UPI / Card)';
  return PAY_LABEL[payment.method] || String(payment.method || '-');
};

const paymentRows = (order, symbol) => {
  const pay = order.payment || {};
  const cod = pay.cod?.enabled ? pay.cod : null;
  const isCash = Boolean(cod) || pay.method === 'cash';
  const status =
    pay.status === 'refunded' || pay.refund?.status === 'processed'
      ? 'REFUNDED'
      : pay.status === 'paid' || cod?.collectedAt
        ? 'PAID'
        : String(order.orderStatus || '').startsWith('cancelled')
          ? 'CANCELLED'
          : isCash
          ? 'CASH ON DELIVERY'
          : String(pay.status || '-').toUpperCase();

  const rows = [
    ['Payment Status', status],
    ['Payment Mode', cod ? 'Cash on Delivery with advance' : paymentLabel(pay)],
    ['Transaction Ref ID', pay.razorpay?.paymentId || '-'],
    ['Delivered At', formatDateTime(order.deliveryState?.deliveredAt || order.deliveredAt)],
  ];
  if (cod) {
    const split = [
      num(cod.advanceWalletAmount) > 0 && `wallet ${money(cod.advanceWalletAmount, symbol)}`,
      num(cod.advanceOnlineAmount) > 0 && `online ${money(cod.advanceOnlineAmount, symbol)}`,
    ].filter(Boolean).join(' + ');
    rows.push(['Advance Paid', `${money(cod.advanceAmount, symbol)}${split ? ` (${split})` : ''}`]);
    if (cod.advanceStatus === 'refunded') rows.push(['Advance Refunded', `${money(cod.refundedAmount, symbol)} to wallet`]);
    else if (cod.collectedAt) rows.push(['Paid in Cash', money(cod.collectedAmount, symbol)]);
    else rows.push(['Balance Due in Cash', money(cod.remainingAmount, symbol)]);
  } else if (num(pay.walletAmount) > 0 && num(pay.onlineAmount) > 0) {
    rows.push(['Split', `Wallet ${money(pay.walletAmount, symbol)} + Online ${money(pay.onlineAmount, symbol)}`]);
  }
  if (!cod && status === 'REFUNDED') rows.push(['Refunded', money(pay.refund?.amount || order.pricing?.total, symbol)]);
  for (const r of order.partialRefunds || []) {
    rows.push(['Part Refund', `${money(r.amount, symbol)}${r.restaurantName || r.reason ? ` (${r.restaurantName || r.reason})` : ''}`]);
  }
  return { rows, paid: status === 'PAID' || status === 'REFUNDED' };
};

/**
 * @param order    stored order
 * @param ctx.company    { name, address, phone, email }
 * @param ctx.vendors    Map sourceId -> { name, category, address, state, gstin, fssai }
 * @param ctx.itemRate   (item) => GST % when known per item, else undefined
 * @param ctx.admin      true adds the settlement block
 * @param ctx.party      one restaurant's / seller's copy: { id, packaging, discount, earnings: [[label, n]], cancelled }.
 *                       Only its items, packaging, tax and earnings; no platform fees, rider or other stores.
 */
export const buildOrderInvoiceModel = (order, ctx) => {
  const symbol = ctx.symbol || (FONTS.unicode ? '₹' : 'Rs. ');
  const p = order.pricing || {};
  const addr = order.deliveryAddress || {};
  const number = order.order_id || order.orderId || String(order._id || '').slice(-8);
  const dropped = new Set(
    (order.pickups || []).filter((x) => x.permanentlyDropped).map((x) => String(x.restaurantId)),
  );
  const items = (order.items || []).filter((it) => !dropped.has(String(it.restaurantId || '')));

  const party = ctx.party;
  const storeId = (it) => String(it.restaurantId || it.sourceId || order.restaurantId || '');
  const vendorIds = [];
  const vendorOf = (it) => {
    const id = storeId(it);
    if (!vendorIds.includes(id)) vendorIds.push(id);
    return id;
  };

  // The order stores one tax figure. Per-item rates are used only when they add up to it.
  const itemTotal = (it) => num(it.price) * num(it.quantity || 1);
  const known = items.map((it) => ctx.itemRate?.(it));
  const tax = num(p.tax);
  // GST on the charges is not GST on the items, so it must not end up in the items' GST %.
  const goodsTax = Math.max(0, tax - num(p.feeGst));
  const fromRates = items.reduce((s, it, i) => s + itemTotal(it) * (num(known[i]) / 100), 0);
  // Rates saved on the order are what was billed, even when a coupon made the tax smaller than price x rate.
  const ratesMatch = items.every((it) => it.gstRate != null)
    || (known.every((r) => r !== undefined) && Math.abs(fromRates - goodsTax) < 1);
  const allGoods = items.reduce((s, it) => s + itemTotal(it), 0);
  const effective = allGoods > 0 ? (goodsTax / allGoods) * 100 : 0;
  const rateOf = (i) => (ratesMatch ? num(known[i]) : effective);

  // Everything above is worked out on the whole order; a party copy then keeps only its own lines.
  const shown = items.map((it, i) => ({ it, rate: rateOf(i) })).filter((x) => !party || storeId(x.it) === String(party.id));
  const goods = shown.reduce((s, x) => s + itemTotal(x.it), 0);

  const itemRows = shown.map(({ it, rate }, i) => {
    const id = vendorOf(it);
    const vendor = ctx.vendors.get(id) || {};
    return [
      String(i + 1),
      [`V${vendorIds.indexOf(id) + 1}: ${vendor.name || it.sourceName || 'Store'}`, vendor.category && `(${vendor.category})`],
      [it.name, it.variantName && `Variant: ${it.variantName}`, it.notes && `Note: ${it.notes}`],
      it.hsn || (it.type === 'quick' ? '-' : '996331'),
      String(it.quantity || 1),
      money(it.price, symbol),
      pct(rate),
      money(itemTotal(it), symbol),
    ];
  });

  const pickups = vendorIds.length || 1;
  const distance = num(p.deliveryFeeBreakdown?.distanceKm ?? p.deliveryDistanceKm);
  const charges = [
    [
      `${pickups > 1 ? 'Multi-Stop ' : ''}Delivery Fee${distance ? ` (Pickups: ${pickups} | Dist: ${distance.toFixed(1)} km)` : ''}`,
      '996812',
      num(p.deliveryFee),
    ],
    ['Packaging Charges', '998540', num(p.packagingFee)],
    ['Handling Charges', '998540', num(p.handlingFee)],
    ['Platform Convenience Fee', '998599', num(p.platformFee)],
  ].filter(([, , amount]) => amount > 0);
  if (party) charges.splice(0, charges.length, ...(num(party.packaging) > 0 ? [['Packaging Charges', '998540', num(party.packaging)]] : []));

  const fees = round(charges.reduce((s, c) => s + c[2], 0));
  const freeDelivery = party ? 0 : num(p.deliveryDiscount);
  const discount = party ? num(party.discount) : num(p.discount);
  const ownTax = party ? party.gst ?? round(shown.reduce((s, x) => s + itemTotal(x.it) * (x.rate / 100), 0)) : tax;
  const grand = party ? round(goods + fees + ownTax - discount) : num(p.total);
  // Whatever the lines above do not explain (a rider tip, rounding) is shown, so the invoice always adds up.
  const rest = party ? 0 : round(grand - (goods + fees + tax - discount - freeDelivery));
  const tip = num(order.driverSettlement?.tip);

  const states = vendorIds.map((id) => ctx.vendors.get(id)?.state).filter(Boolean);
  const totals = [
    ['Items Total (Excl. Tax)', money(goods, symbol)],
    [party ? 'Packaging Charges' : 'Delivery, Packaging & Platform Fees', money(fees, symbol)],
    ...(freeDelivery > 0 ? [['Delivery Discount', `- ${money(freeDelivery, symbol)}`]] : []),
    ...(discount > 0 ? [[party ? 'Coupon Discount (funded by you)' : `Promo / Coupon Discount${p.couponCode ? ` (${p.couponCode})` : ''}`, `- ${money(discount, symbol)}`]] : []),
    ...(ownTax > 0 ? taxLines(ownTax, states[0], addr.state).map(([l, v]) => [l, money(v, symbol)]) : []),
    ...(Math.abs(rest) >= 0.01
      ? [[tip > 0 && Math.abs(rest - tip) < 1 ? 'Rider Tip' : rest > 0 ? 'Other Charges' : 'Adjustment',
        `${rest < 0 ? '- ' : ''}${money(Math.abs(rest), symbol)}`]]
      : []),
  ];

  const { rows: allPayment, paid } = paymentRows(order, symbol);
  // Amounts in the payment block belong to the whole order, so a party sees only how and whether it was paid.
  const payment = party
    ? allPayment.filter(([label]) => ['Payment Status', 'Payment Mode', 'Delivered At'].includes(label))
    : allPayment;
  const cancelled = Boolean(party?.cancelled) || String(order.orderStatus || '').startsWith('cancelled');
  const addressLine = [addr.street, addr.additionalDetails, addr.city, addr.state, addr.zipCode].filter(Boolean).join(', ');
  const rider = order.dispatch?.deliveryPartnerId || order.deliveryPartnerId;

  return {
    symbol,
    company: { ...ctx.company, ...platformTaxIds(ctx.company) },
    orderType: ctx.kind === 'quick'
      ? vendorIds.length > 1 ? 'Multi-Vendor Marketplace Order' : 'Marketplace Order'
      : vendorIds.length > 1 ? 'Multi-Restaurant Food Order' : 'Food Order',
    meta: [
      ['Invoice No.', `INV-${number}`],
      ['Invoice Date', formatDate(order.createdAt)],
      ['App Order ID', String(number)],
      ['Order Time', `${formatDate(order.createdAt)}, ${formatTime(order.createdAt)}`],
      ['Place of Supply', addr.state || '-'],
    ],
    customer: {
      name: ctx.customer?.name || addr.fullName || addr.name || order.customerName || 'Customer',
      lines: [
        addressLine,
        !party && `Phone: ${ctx.customer?.phone || addr.phone || order.customerPhone || '-'}`,
        'Customer GSTIN (B2B): N/A',
        !party && `Delivery Partner ID: ${rider ? String(rider._id || rider).slice(-8).toUpperCase() : '-'}`,
      ].filter(Boolean),
    },
    suppliersTitle: ctx.kind === 'quick' ? 'SUPPLIED BY (MARKETPLACE VENDORS)' : 'SUPPLIED BY (RESTAURANTS)',
    suppliers: (vendorIds.length ? vendorIds : [String(order.restaurantId || '')]).map((id) => {
      const v = ctx.vendors.get(id) || {};
      return {
        name: v.name || order.restaurantName || 'Store',
        category: v.category,
        lines: [
          v.address && `Addr: ${v.address}`,
          [`GSTIN: ${v.gstin || 'Not registered'}`, v.fssai && `FSSAI: ${v.fssai}`].filter(Boolean).join('  |  '),
        ],
      };
    }),
    tables: [
      {
        title: '1. ITEMIZED ORDER SUMMARY',
        dark: true,
        columns: [
          { label: '#', w: 4 },
          { label: 'Vendor / Category', w: 18 },
          { label: 'Item Name & Specifications', w: 27 },
          { label: 'HSN/SAC', w: 11 },
          { label: 'Qty', w: 6, align: 'right' },
          { label: 'Rate', w: 12, align: 'right' },
          { label: 'GST %', w: 9, align: 'right' },
          { label: 'Total', w: 13, align: 'right' },
        ],
        rows: itemRows,
      },
      {
        title: party ? '2. PACKAGING CHARGES' : '2. DELIVERY & PLATFORM SERVICE CHARGES (BILLED BY PLATFORM)',
        columns: [
          { label: 'Service Description', w: 52 },
          { label: 'SAC Code', w: 14 },
          { label: 'Base Fee', w: 13, align: 'right' },
          { label: 'GST %', w: 8, align: 'right' },
          { label: 'Amount', w: 13, align: 'right' },
        ],
        rows: charges.map(([label, sac, amount]) => [label, sac, money(amount, symbol), '-', money(amount, symbol)]),
      },
    ],
    payment,
    totals,
    grand: [cancelled ? 'Order Value (Cancelled)' : party ? 'Your Order Value' : paid ? 'Grand Total Paid' : 'Grand Total', grand],
    notes: [
      ...(ctx.kind === 'quick'
        ? ['For electronics and branded goods, keep this invoice as proof of purchase for the manufacturer warranty.']
        : ['Food items are prepared and packed by the respective restaurant; its FSSAI details apply.']),
      'This is a computer-generated invoice and needs no physical signature.',
    ],
    // The payouts stored on a cancelled order were only planned; nobody was paid them.
    settlement: cancelled ? null : party ? party.earnings : ctx.admin ? settlementRows(order) : null,
    settlementTitle: party ? 'YOUR EARNINGS' : undefined,
    details: ctx.admin ? orderDetails(order, { ...ctx.parties, customer: ctx.customer }, symbol) : [],
  };
};

const settlementRows = (order) => {
  const rows = [];
  for (const s of order.restaurantSettlement || []) {
    const name = s.restaurantName || 'Restaurant';
    rows.push([`${name}: commission`, num(s.commission)]);
    rows.push([`${name}: payout`, num(s.restaurantPayout)]);
  }
  const rider = order.driverSettlement?.driverPayout ?? order.riderEarning;
  if (rider != null) rows.push(['Rider payout', num(rider)]);
  if (num(order.tipAmount) > 0) rows.push(['Rider tip', num(order.tipAmount)]);
  const revenue = order.platformRevenue;
  if (revenue) rows.push(['Platform revenue (fee + commission + delivery margin)', num(revenue.platformFee) + num(revenue.commission) + num(revenue.deliveryMargin)]);
  else if (order.platformProfit != null) rows.push(['Platform profit', num(order.platformProfit)]);
  return rows;
};
