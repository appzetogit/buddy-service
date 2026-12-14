import { FoodUser } from '../../../core/users/user.model.js';
import { Seller } from '../seller/models/seller.model.js';
import { QuickCategory } from '../models/category.model.js';
import { FoodOrder } from '../../food/orders/models/order.model.js';
import { FoodRestaurant } from '../../food/restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner } from '../../food/delivery/models/deliveryPartner.model.js';
import { FoodFeeSettings } from '../../food/admin/models/feeSettings.model.js';
import { loadCompany } from '../../taxi/services/invoiceService.js';
import { renderInvoice } from '../../common/invoice/invoicePdf.js';
import { buildOrderInvoiceModel, paymentLabel } from '../../common/invoice/orderInvoiceModel.js';

/** How the order was paid, as the customer would say it. */
export const quickPaymentLabel = paymentLabel;

const joinAddress = (...parts) => parts.filter(Boolean).join(', ');
const validIds = (ids) => [...new Set(ids.map(String))].filter((id) => /^[a-f0-9]{24}$/i.test(id));

/** Name, address and registrations of every store on the order, keyed by its id. */
const loadVendors = async (restaurantIds, sellerIds, categoryOf) => {
  const [restaurants, sellers] = await Promise.all([
    FoodRestaurant.find({ _id: { $in: validIds(restaurantIds) } })
      .select('restaurantName gstNumber fssaiNumber addressLine1 addressLine2 area city state pincode location')
      .lean(),
    Seller.find({ _id: { $in: validIds(sellerIds) } }).select('shopName name location documents').lean(),
  ]);
  const vendors = new Map();
  for (const r of restaurants) {
    vendors.set(String(r._id), {
      name: r.restaurantName,
      category: 'Food',
      address: joinAddress(r.addressLine1, r.addressLine2, r.area, r.city, r.state, r.pincode)
        || r.location?.formattedAddress || r.location?.address,
      state: r.state || r.location?.state,
      gstin: r.gstNumber,
      fssai: r.fssaiNumber,
    });
  }
  for (const s of sellers) {
    vendors.set(String(s._id), {
      name: s.shopName || s.name,
      category: categoryOf.get(String(s._id)) || 'Marketplace',
      address: s.location?.formattedAddress || s.location?.address,
      gstin: s.documents?.gstNumber,
      fssai: s.documents?.fssaiNumber,
    });
  }
  return vendors;
};

/** Store and rider contacts, printed on the admin copy only. */
const loadParties = async (order, restaurantIds, sellerIds) => {
  const riderIds = validIds([
    order.dispatch?.deliveryPartnerId,
    order.dispatch?.sharedPartnerId,
    ...(order.dispatchPlan?.legs || []).map((l) => l.deliveryPartnerId),
  ].filter(Boolean));
  const [restaurants, sellers, riders] = await Promise.all([
    FoodRestaurant.find({ _id: { $in: validIds(restaurantIds) } })
      .select('restaurantName ownerName ownerPhone ownerEmail primaryContactNumber').lean(),
    Seller.find({ _id: { $in: validIds(sellerIds) } }).select('shopName name phone email').lean(),
    FoodDeliveryPartner.find({ _id: { $in: riderIds } }).select('name phone vehicleType vehicleName vehicleNumber').lean(),
  ]);
  return {
    vendors: [
      ...restaurants.map((r) => ({ name: r.restaurantName, owner: r.ownerName, phone: r.primaryContactNumber || r.ownerPhone, email: r.ownerEmail })),
      ...sellers.map((x) => ({ name: x.shopName, owner: x.name, phone: x.phone, email: x.email })),
    ],
    riders: new Map(riders.map((r) => [String(r._id), r])),
  };
};

/** Invoice PDF of a QC order. `admin` adds the settlement and the full order record. */
export const buildQuickInvoicePdf = async (order, { admin = false } = {}) => {
  const items = order.items || [];
  const headerIds = validIds(items.map((i) => i.headerId).filter(Boolean));
  const [{ company, symbol }, customer, headers] = await Promise.all([
    loadCompany(),
    order.userId ? FoodUser.findById(order.userId).select('name phone email').lean() : null,
    headerIds.length ? QuickCategory.find({ _id: { $in: headerIds } }).select('name gst').lean() : [],
  ]);
  const header = new Map(headers.map((h) => [String(h._id), h]));
  const categoryOf = new Map(
    items.filter((i) => header.get(String(i.headerId))).map((i) => [String(i.sourceId), header.get(String(i.headerId)).name]),
  );
  const restaurantIds = items.filter((i) => i.type === 'food').map((i) => i.sourceId);
  const sellerIds = items.filter((i) => i.type !== 'food').map((i) => i.sourceId);
  const [vendors, parties] = await Promise.all([
    loadVendors(restaurantIds, sellerIds, categoryOf),
    admin ? loadParties(order, restaurantIds, sellerIds) : null,
  ]);
  return renderInvoice(buildOrderInvoiceModel(order, {
    kind: 'quick',
    company,
    symbol,
    customer,
    vendors,
    itemRate: (it) => header.get(String(it.headerId))?.gst,
    parties,
    admin,
  }));
};

/**
 * The same invoice for a Food order. A customer gets only their own order (null otherwise);
 * `admin` skips the owner check (the admin's zone scope still applies) and adds the settlement block.
 */
export const buildFoodInvoicePdf = async (identityFilter, userId, { admin = false } = {}) => {
  const order = await FoodOrder.findOne(admin ? identityFilter : { ...identityFilter, userId }).lean();
  if (!order) return null;
  const [{ company, symbol }, customer, fees] = await Promise.all([
    loadCompany(),
    FoodUser.findById(order.userId).select('name phone email').lean(),
    FoodFeeSettings.findOne({ isActive: true }).sort({ createdAt: -1 }).select('gstRate').lean(),
  ]);
  const restaurantIds = [order.restaurantId, ...(order.items || []).map((i) => i.restaurantId)].filter(Boolean);
  const [vendors, parties] = await Promise.all([
    loadVendors(restaurantIds, [], new Map()),
    admin ? loadParties(order, restaurantIds, []) : null,
  ]);
  const rate = Number(fees?.gstRate) || 0;
  const number = order.order_id || order.orderId || String(order._id).slice(-8);
  const pdf = await renderInvoice(buildOrderInvoiceModel(order, {
    kind: 'food',
    company,
    symbol,
    customer,
    vendors,
    itemRate: () => rate,
    parties,
    admin,
  }));
  return { number, pdf };
};
