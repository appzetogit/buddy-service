import test from 'node:test';
import assert from 'node:assert/strict';
import { amountInWords, renderInvoice, taxLines } from '../src/modules/common/invoice/invoicePdf.js';
import { buildOrderInvoiceModel } from '../src/modules/common/invoice/orderInvoiceModel.js';
import { companyFrom } from '../src/modules/common/invoice/company.js';
import { buildRideLayout, stateFromAddress } from '../src/modules/common/invoice/rideInvoiceModel.js';
import { earningRows } from '../src/modules/quick-commerce/services/quickInvoice.service.js';
import { resolveSellerEarnings } from '../src/modules/quick-commerce/utils/sellerReceivable.helpers.js';

const company = { name: 'Buddy', address: 'Indore', phone: '1', email: 'a@b.in' };
const rupees = (text) => Number(String(text).replace(/[^0-9.-]/g, ''));
/** Totals rows (discounts carry their own minus sign) must add up to the grand total. */
const addsUp = (model) =>
  assert.ok(Math.abs(model.totals.reduce((s, [, v]) => s + rupees(v), 0) - model.grand[1]) < 0.01, JSON.stringify(model.totals));

const foodOrder = {
  order_id: 'FOD-1',
  createdAt: new Date('2026-12-14T09:00:00Z'),
  items: [{ name: 'Milk', price: 70, quantity: 1, restaurantId: 'r1' }],
  deliveryAddress: { street: 'Ramnagar Road', city: 'Kashipur', state: 'Uttarakhand' },
  pricing: { subtotal: 70, tax: 4, packagingFee: 10, deliveryFee: 80, platformFee: 5, total: 189 },
  driverSettlement: { tip: 20, driverPayout: 50 },
  payment: { method: 'razorpay', status: 'paid' },
};
const ctx = { kind: 'food', company, vendors: new Map([['r1', { name: 'Kaleva', state: 'Uttarakhand' }]]), itemRate: () => 5 };

test('amount in words uses Indian grouping', () => {
  assert.equal(amountInWords(169), 'Rupees One Hundred Sixty Nine Only');
  assert.equal(amountInWords(1234567.5), 'Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Fifty Paise Only');
  assert.equal(amountInWords(0), 'Rupees Zero Only');
});

test('tax is halved inside a state and IGST across states', () => {
  assert.deepEqual(taxLines(5, 'MP', 'mp'), [['Total CGST', 2.5], ['Total SGST', 2.5]]);
  assert.deepEqual(taxLines(5, 'MP', 'UP'), [['Total IGST', 5]]);
});

test('food totals add up, the tip is named and only the admin copy has settlement', () => {
  const model = buildOrderInvoiceModel(foodOrder, ctx);
  addsUp(model);
  assert.ok(model.totals.some(([label]) => label === 'Rider Tip'));
  assert.equal(model.tables[0].rows[0][6], '5%');
  assert.equal(model.settlement, null);
  assert.ok(buildOrderInvoiceModel(foodOrder, { ...ctx, admin: true }).settlement.length);
});

test('a dropped restaurant is left off the invoice', () => {
  const model = buildOrderInvoiceModel({
    ...foodOrder,
    items: [...foodOrder.items, { name: 'Gone', price: 50, quantity: 1, restaurantId: 'r2' }],
    pickups: [{ restaurantId: 'r2', permanentlyDropped: true }],
  }, ctx);
  assert.equal(model.tables[0].rows.length, 1);
  addsUp(model);
});

const ride = {
  company,
  invoiceNumber: 'INV-1',
  invoiceDate: '14 December 2026',
  serviceTax: 0,
  forCustomer: true,
  trip: { serviceType: 'RIDE', customerName: 'A', customerPhone: '1', driverName: 'B', driverPhone: '2', vehicleName: 'Bike', vehicleNumber: '-', pickup: '126, Kasal Pura, Khandwa, Madhya Pradesh 450001, India', drop: 'x', distanceKm: 3, durationMins: 8 },
  fare: { symbol: '₹', baseFare: 40, platformFee: 2.48, waitingCharge: 0, airportFee: 0, discountAmount: 10, tipAmount: 5, surgeMultiplier: 1, tripFare: 54, total: 59 },
  payment: { detail: 'Cash', cod: null },
};

test('ride totals add up and the customer never sees settlement', () => {
  const model = buildRideLayout(ride);
  addsUp(model);
  assert.equal(model.settlement, null);
  assert.equal(stateFromAddress(ride.trip.pickup), 'Madhya Pradesh');
});

test('both layouts render to a PDF', async () => {
  for (const model of [buildOrderInvoiceModel(foodOrder, ctx), buildRideLayout(ride)]) {
    const pdf = await renderInvoice(model);
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  }
});

test('Business setup wins on the invoice and blanks keep the older details', () => {
  const fallback = { name: 'Buddy', address: 'Indore', email: 'old@b.in', phone: '1' };
  const set = companyFrom({ companyName: 'Sooper Buddy', address: 'MG Road', state: 'MP', pincode: '452001', gstin: '23ABCDE1234F1Z5' }, fallback);
  assert.equal(set.name, 'Sooper Buddy');
  assert.equal(set.address, 'MG Road, MP, 452001');
  assert.equal(set.email, 'old@b.in');
  assert.equal(companyFrom({ pincode: '452001' }, fallback).address, 'Indore');
  assert.equal(buildOrderInvoiceModel(foodOrder, { ...ctx, company: set }).company.gstin, '23ABCDE1234F1Z5');
});

test('only the admin copy carries the full order record, and never an OTP', () => {
  const order = {
    ...foodOrder,
    orderStatus: 'cancelled_by_admin',
    payment: { method: 'cash', status: 'cod_pending' },
    statusHistory: [{ at: new Date(), to: 'cancelled_by_admin', byRole: 'ADMIN', note: 'no rider' }],
    pickups: [{ restaurantId: 'r1', pickupOtp: '9472' }],
    deliveryOtp: '5555',
  };
  assert.deepEqual(buildOrderInvoiceModel(order, ctx).details, []);
  const admin = buildOrderInvoiceModel(order, { ...ctx, admin: true });
  const printed = JSON.stringify(admin.details);
  assert.ok(printed.includes('no rider'));
  assert.ok(!printed.includes('9472') && !printed.includes('5555'));
  assert.deepEqual(admin.payment[0], ['Payment Status', 'CANCELLED']);
  assert.equal(admin.settlement, null);
  assert.equal(admin.grand[0], 'Order Value (Cancelled)');
});

test('a cancelled trip is not printed as paid, and the customer copy has no record', () => {
  const trip = { status: 'cancelled', cancelReason: 'driver late', otp: '1234' };
  const admin = buildRideLayout({ ...ride, forCustomer: false, ride: trip });
  assert.deepEqual(admin.payment[0], ['Payment Status', 'CANCELLED']);
  assert.ok(JSON.stringify(admin.details).includes('driver late'));
  assert.equal(admin.settlement, null);
  assert.ok(!JSON.stringify(admin.details).includes('1234'));
  assert.deepEqual(buildRideLayout({ ...ride, ride: trip }).details, []);
});

test('a restaurant copy has only its own lines and earnings, and adds up', () => {
  const order = {
    ...foodOrder,
    items: [...foodOrder.items, { name: 'Pizza', price: 130, quantity: 1, restaurantId: 'r2' }],
    pricing: { ...foodOrder.pricing, tax: 10, total: 325 },
  };
  const vendors = new Map([...ctx.vendors, ['r2', { name: 'Other', state: 'Uttarakhand' }]]);
  const party = { id: 'r1', packaging: 10, discount: 7, earnings: earningRows({ goods: 70, packaging: 10, commission: 14, discount: 7, payout: 59 }) };
  const model = buildOrderInvoiceModel(order, { ...ctx, vendors, party, admin: false });
  addsUp(model);
  assert.equal(model.grand[1], 76.5); // 70 + 10 packaging + 3.5 GST - 7 own coupon
  assert.equal(model.tables[0].rows.length, 1);
  assert.equal(model.suppliers.length, 1);
  assert.doesNotMatch(JSON.stringify(model), /Pizza|Other|Platform Convenience|Delivery Fee|Rider|Phone:|Delivery Partner/);
  assert.deepEqual(model.settlement.at(-1), ['Your Net Payout', 59]);
  assert.equal(model.settlement.reduce((s, [, v]) => s + v, 0) - 59, 59); // rows above the payout add up to it
  assert.equal(buildOrderInvoiceModel(order, { ...ctx, vendors, party: { ...party, cancelled: true } }).settlement, null);
});

test('seller earnings fill in what older rows lack', () => {
  assert.deepEqual(resolveSellerEarnings({ subtotal: 100, commission: 10, receivable: 90 }, { subtotal: 200, packagingFee: 20 }),
    { packingFee: 10, productEarnings: 90, couponDiscount: 0, receivable: 100 });
});
