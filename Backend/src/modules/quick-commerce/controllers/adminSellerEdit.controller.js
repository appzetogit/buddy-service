import mongoose from 'mongoose';
import { Seller } from '../seller/models/seller.model.js';

const txt = (v) => (v == null ? '' : String(v).trim());
const last10 = (v) => String(v || '').replace(/\D/g, '').slice(-10);
const URL_FIELDS = new Set(['upiQrImage', 'shopImage', 'fssaiImage', 'medicalLicenseImage', 'shopLicenseImage']);
const DATE_FIELDS = new Set(['fssaiExpiry', 'medicalLicenseExpiry', 'shopLicenseExpiry']);

// Fields the admin may change, per section. Only keys present in the body are touched.
const SECTIONS = {
  bankInfo: ['bankName', 'accountHolderName', 'accountNumber', 'ifscCode', 'accountType', 'upiId', 'upiQrImage'],
  documents: ['panNumber', 'gstRegistered', 'gstNumber', 'gstLegalName', 'fssaiNumber', 'fssaiExpiry', 'fssaiImage',
    'medicalLicenseNumber', 'medicalLicenseExpiry', 'medicalLicenseImage', 'shopLicenseNumber', 'shopLicenseExpiry', 'shopLicenseImage'],
  shopInfo: ['businessType', 'alternatePhone', 'supportEmail', 'openingHours', 'shopImage', 'zoneId', 'zoneName', 'zoneSource'],
};

/** Pure: turns the admin's form body into a flat `$set` map, or throws Error(message) for bad input. */
export const buildAdminSellerSet = (body = {}) => {
  const set = {};
  if (body.name !== undefined) {
    if (!txt(body.name)) throw new Error('Owner name cannot be empty');
    set.name = txt(body.name);
  }
  if (body.shopName !== undefined) {
    if (!txt(body.shopName)) throw new Error('Shop name cannot be empty');
    set.shopName = txt(body.shopName);
  }
  if (body.email !== undefined) {
    const email = txt(body.email).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email');
    set.email = email;
  }
  if (body.phone !== undefined) {
    if (last10(body.phone).length !== 10) throw new Error('Enter a valid 10 digit phone number');
    set.phone = txt(body.phone);
  }
  for (const [section, keys] of Object.entries(SECTIONS)) {
    const src = body[section];
    if (!src || typeof src !== 'object') continue;
    for (const key of keys) {
      if (src[key] === undefined) continue;
      let val = src[key];
      if (key === 'gstRegistered') val = val === true || val === 'true';
      else if (DATE_FIELDS.has(key)) {
        if (txt(val)) {
          const d = new Date(val);
          if (Number.isNaN(d.getTime())) throw new Error(`${key} is not a valid date`);
          val = d;
        } else val = null;
      } else if (URL_FIELDS.has(key)) {
        val = txt(val);
        if (val && !/^(https?:\/\/|\/uploads\/)/i.test(val)) throw new Error(`${key} must be an uploaded file link`);
      } else if (key === 'zoneId') {
        val = txt(val);
        if (val && !mongoose.isValidObjectId(val)) throw new Error('Zone is not valid');
        val = val || null;
      } else if (key === 'zoneSource') {
        val = txt(val).toLowerCase();
        if (!['', 'quick', 'food'].includes(val)) throw new Error('Zone source is not valid');
      } else val = txt(val);
      set[`${section}.${key}`] = val;
    }
  }
  if (set['shopInfo.alternatePhone'] && last10(set['shopInfo.alternatePhone']).length !== 10) {
    throw new Error('Alternate phone must be 10 digits');
  }
  const address = body.address !== undefined ? txt(body.address) : undefined;
  const lat = body.lat !== undefined && body.lat !== '' ? Number(body.lat) : undefined;
  const lng = body.lng !== undefined && body.lng !== '' ? Number(body.lng) : undefined;
  if ((lat !== undefined && !Number.isFinite(lat)) || (lng !== undefined && !Number.isFinite(lng))) {
    throw new Error('Location is not valid');
  }
  if (lat !== undefined && lng !== undefined) {
    set['location.type'] = 'Point';
    set['location.coordinates'] = [lng, lat];
    set['location.latitude'] = lat;
    set['location.longitude'] = lng;
  }
  if (address !== undefined) {
    set['location.address'] = address;
    set['location.formattedAddress'] = address;
  }
  return set;
};

export const updateAdminSellerProfile = async (req, res) => {
  const { sellerId } = req.params;
  if (!mongoose.isValidObjectId(sellerId)) return res.status(400).json({ success: false, message: 'Invalid seller id' });
  let set;
  try {
    set = buildAdminSellerSet(req.body || {});
  } catch (e) {
    return res.status(400).json({ success: false, message: e.message });
  }
  if (!Object.keys(set).length) return res.status(400).json({ success: false, message: 'Nothing to update' });

  const seller = await Seller.findById(sellerId);
  if (!seller || seller.isDeleted) return res.status(404).json({ success: false, message: 'Seller not found' });

  const others = { _id: { $ne: seller._id }, isDeleted: { $ne: true }, accountStatus: { $ne: 'deleted' } };
  if (set.email && set.email !== seller.email && (await Seller.exists({ ...others, email: set.email }))) {
    return res.status(409).json({ success: false, message: 'This email is already used by another seller' });
  }
  const nextPhone = set.phone && last10(set.phone) !== last10(seller.phone) ? last10(set.phone) : '';
  if (nextPhone && (await Seller.exists({ ...others, $or: [{ phoneLast10: nextPhone }, { alternatePhoneLast10: nextPhone }] }))) {
    return res.status(409).json({ success: false, message: 'This phone number is already registered with another seller' });
  }
  const alt = last10(set['shopInfo.alternatePhone']);
  if (alt) {
    if (alt === last10(set.phone || seller.phone)) {
      return res.status(400).json({ success: false, message: 'Alternate number cannot be the same as the login number' });
    }
    if (alt !== last10(seller.shopInfo?.alternatePhone) &&
      (await Seller.exists({ ...others, $or: [{ phoneLast10: alt }, { alternatePhoneLast10: alt }] }))) {
      return res.status(409).json({ success: false, message: 'This alternate number is already registered with another seller' });
    }
  }

  // 2dsphere index: an address-only edit on a seller without coordinates needs a placeholder point, as the seller app does.
  if (set['location.address'] !== undefined && set['location.coordinates'] === undefined && !seller.location?.coordinates?.length) {
    set['location.type'] = 'Point';
    set['location.coordinates'] = [0, 0];
    set['location.latitude'] = 0;
    set['location.longitude'] = 0;
  }

  // save() (not updateOne) so the model's hooks keep phoneLast10 / alternatePhoneLast10 in step.
  for (const [path, value] of Object.entries(set)) seller.set(path, value);
  await seller.save();
  const out = seller.toObject();
  delete out.password;
  return res.json({ success: true, message: 'Seller updated', result: out });
};

/**
 * Admin adds a seller directly (the Food "Add restaurant" equivalent): same fields as the seller's own onboarding,
 * approved at once. Documents still missing => held (hidden from customers) until Full Approve, like a normal first approval.
 */
export const createAdminSeller = async (req, res) => {
  let set;
  try {
    set = buildAdminSellerSet(req.body || {});
  } catch (e) {
    return res.status(400).json({ success: false, message: e.message });
  }
  const need = [
    [set.name, 'Seller name is required'],
    [set.shopName, 'Shop name is required'],
    [set.phone, 'Primary phone is required'],
    [set['shopInfo.zoneId'], 'Select the service zone'],
    [set['location.coordinates'], 'Pick the store location on the map'],
  ].find(([val]) => !val);
  if (need) return res.status(400).json({ success: false, message: need[1] });

  const phone10 = last10(set.phone);
  const alt = last10(set['shopInfo.alternatePhone']);
  if (alt && alt === phone10) return res.status(400).json({ success: false, message: 'Alternate number cannot be the same as the login number' });
  const live = { isDeleted: { $ne: true }, accountStatus: { $ne: 'deleted' } };
  const taken = [phone10, alt].filter(Boolean);
  if (await Seller.exists({ ...live, $or: [{ phoneLast10: { $in: taken } }, { alternatePhoneLast10: { $in: taken } }] })) {
    return res.status(409).json({ success: false, message: 'This phone number is already registered with another seller' });
  }
  if (set.email && (await Seller.exists({ ...live, email: set.email }))) {
    return res.status(409).json({ success: false, message: 'This email is already used by another seller' });
  }
  const categoryIds = Array.isArray(req.body?.businessCategoryIds) ? req.body.businessCategoryIds : null;

  const seller = new Seller({
    // same placeholder the seller app uses when no email is given (email has a unique index)
    email: set.email || `seller${phone10}@seller.local`,
    isVerified: true,
    isActive: true,
    isAcceptingOrders: true,
    approved: true,
    approvalStatus: 'approved',
    onboardingSubmitted: true,
    wasEverApproved: true,
    approvedAt: new Date(),
  });
  for (const [path, value] of Object.entries(set)) seller.set(path, value);
  await seller.save();

  if (categoryIds) {
    try {
      const { setSellerBusinessCategories } = await import('../services/businessCategory.service.js');
      await setSellerBusinessCategories(seller._id, categoryIds);
    } catch (e) {
      await Seller.deleteOne({ _id: seller._id });
      return res.status(400).json({ success: false, message: e.message });
    }
  }
  const { holdIfIncomplete } = await import('../../../core/verification/verification.service.js');
  const docsHold = await holdIfIncomplete('seller', seller._id).catch(() => false);
  // Other outlets listed in the same form: same owner/location/bank, live at once (the main seller is approved).
  const outletErrors = [];
  const { addOutlet } = await import('../seller/services/outlets.service.js');
  for (const o of Array.isArray(req.body?.outlets) ? req.body.outlets.slice(0, 20) : []) {
    try {
      await addOutlet(seller._id, { shopName: o.shopName, openingHours: o.openingHours, shopImage: o.shopImage, businessCategoryIds: Array.isArray(o.businessCategoryIds) ? o.businessCategoryIds : undefined }, { byAdmin: true });
    } catch (e) { outletErrors.push(`${o?.shopName || 'outlet'}: ${e.message}`); }
  }
  const base = docsHold ? 'Seller added; documents pending, hidden from customers until Full Approve' : 'Seller added';
  return res.status(201).json({ success: true, message: outletErrors.length ? `${base}. Some outlets were not added (${outletErrors.join('; ')})` : base, result: { id: String(seller._id), docsHold, outletErrors } });
};
