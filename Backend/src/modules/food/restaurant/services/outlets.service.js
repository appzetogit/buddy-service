import mongoose from 'mongoose';
import { FoodRestaurant, RESTAURANT_GST } from '../models/restaurant.model.js';
import { shareGstWithOutlets } from '../../../../utils/outletGst.js';
import { ValidationError, ForbiddenError, NotFoundError } from '../../../../core/auth/errors.js';
import { updateRestaurantAcceptingOrders } from './restaurant.service.js';
import { FoodItem } from '../../admin/models/food.model.js';
import { upsertOutletTimingsForRestaurant, getOutletTimingsForRestaurant } from './outletTimings.service.js';

const oid = (v) => new mongoose.Types.ObjectId(String(v));

const LIST_FIELDS = 'rejectionReason adminRemarks restaurantName status isAcceptingOrders isActive parentRestaurantId profileImage area city addressLine1 location.addressLine1 location.area location.city';

/** Main restaurant id of the group this restaurant belongs to. */
export async function getGroupRootId(restaurantId) {
  const doc = await FoodRestaurant.findById(restaurantId).select('parentRestaurantId').lean();
  if (!doc) return null;
  return String(doc.parentRestaurantId || doc._id);
}

/** All outlet ids (main + branches) of the owner this restaurant belongs to. */
export async function getOutletIds(restaurantId) {
  const root = await getGroupRootId(restaurantId);
  if (!root) return [String(restaurantId)];
  const docs = await FoodRestaurant.find({ $or: [{ _id: oid(root) }, { parentRestaurantId: oid(root) }] }).select('_id').lean();
  return docs.map((d) => String(d._id));
}

export async function assertSameGroup(activeId, targetId) {
  const ids = await getOutletIds(activeId);
  if (!ids.includes(String(targetId))) throw new ForbiddenError('This outlet does not belong to your account');
  return ids;
}

export async function listOutlets(activeId) {
  const ids = await getOutletIds(activeId);
  const docs = await FoodRestaurant.find({ _id: { $in: ids.map(oid) } }).select(LIST_FIELDS).sort({ createdAt: 1 }).lean();
  return docs.map((d) => ({
    id: String(d._id),
    name: d.restaurantName,
    status: d.status,
    rejectionReason: d.status === 'rejected' ? (d.rejectionReason || d.adminRemarks || '') : '',
    isAcceptingOrders: d.isAcceptingOrders !== false,
    isMain: !d.parentRestaurantId,
    isActive: String(d._id) === String(activeId),
    address: [d.location?.addressLine1 || d.addressLine1, d.location?.area || d.area, d.location?.city || d.city].filter(Boolean).join(', '),
    profileImage: d.profileImage || '',
  }));
}

export async function setOutletAvailability(activeId, targetId, value) {
  await assertSameGroup(activeId, targetId);
  return updateRestaurantAcceptingOrders(targetId, value);
}

/** One switch to turn every approved outlet off/on. Outlets that cannot go online are skipped, not failed. */
export async function setAllOutletsAvailability(activeId, value) {
  const ids = await getOutletIds(activeId);
  const results = [];
  for (const id of ids) {
    try { await updateRestaurantAcceptingOrders(id, value); results.push({ id, ok: true }); }
    catch (e) { results.push({ id, ok: false, message: e.message }); }
  }
  return results;
}

// Copied from the main restaurant: owner, documents and the brand's single bank account.
const COPY_FROM_MAIN = [
  'ownerName', 'ownerPhone', 'primaryContactNumber', 'pureVegRestaurant', 'dietaryType', 'zoneId', 'businessModel',
  'panNumber', 'nameOnPan', 'panImage', 'gstRegistered', 'gstNumber', 'gstLegalName', 'gstAddress', 'gstImage',
  'fssaiNumber', 'fssaiExpiry', 'fssaiImage', 'accountNumber', 'ifscCode', 'accountHolderName', 'accountType', 'upiId', 'upiQrImage',
  'cuisines', 'estimatedDeliveryTime', 'prepTime', 'packagingFee', 'docsHold',
  // Same devices: the owner also gets this outlet's approval / rejection / order alerts.
  'fcmTokens', 'fcmTokenMobile',
];

/** Creates an extra outlet under the owner's main restaurant. It goes to admin approval like any new restaurant. */
export async function addOutlet(activeId, body = {}, { byAdmin = false } = {}) {
  const rootId = await getGroupRootId(activeId);
  const main = await FoodRestaurant.findById(rootId).lean();
  if (!main) throw new NotFoundError('Restaurant not found');
  if (main.status !== 'approved') throw new ValidationError('Your main restaurant must be approved before adding outlets');
  const name = String(body.restaurantName || '').trim();
  if (!name) throw new ValidationError('Outlet name is required');
  const clash = await FoodRestaurant.findOne({ restaurantNameNormalized: name.toLowerCase().replace(/\s+/g, ' '), $or: [{ _id: oid(rootId) }, { parentRestaurantId: oid(rootId) }] }).select('_id').lean();
  if (clash) throw new ValidationError('You already have an outlet with this name');

  const data = {};
  for (const k of COPY_FROM_MAIN) if (main[k] !== undefined) data[k] = main[k];
  Object.assign(data, {
    restaurantName: name,
    parentRestaurantId: oid(rootId),
    // Same place by default (owners run several kitchens at one address); can be changed in the outlet's profile.
    location: body.location || main.location,
    addressLine1: body.addressLine1 ?? main.addressLine1,
    area: body.area ?? main.area,
    city: body.city ?? main.city,
    state: body.state ?? main.state,
    pincode: body.pincode ?? main.pincode,
    // Own pictures if given, otherwise the main restaurant's.
    profileImage: body.profileImage ? String(body.profileImage?.url || body.profileImage) : main.profileImage,
    menuImages: Array.isArray(body.menuImages) && body.menuImages.length
      ? body.menuImages.map((m) => String(m?.url || m)).filter(Boolean)
      : main.menuImages,
    // Admin-made outlets are approved at once (the restaurant switches orders on itself); an owner's own outlet waits for admin approval.
    ...(byAdmin
      ? { status: 'approved', approvedAt: new Date(), isAcceptingOrders: false, onboardingStatus: 'APPROVED' }
      : { status: 'pending', isAcceptingOrders: false, onboardingStatus: 'SUBMITTED', pendingUpdateReason: 'New Outlet' }),
  });
  const doc = await FoodRestaurant.create(data);
  // Own opening/closing hours for this outlet (everything else follows the main restaurant).
  // No own hours given: start with the main restaurant's hours.
  const timings = body.outletTimings && typeof body.outletTimings === 'object'
    ? body.outletTimings
    : (await getOutletTimingsForRestaurant(rootId).catch(() => null))?.outletTimings;
  if (timings) await upsertOutletTimingsForRestaurant(doc._id, timings).catch(() => {});
  return { id: String(doc._id), name: doc.restaurantName, status: doc.status };
}

/** Admin: attach existing restaurants to a main restaurant as outlets (manual grouping). */
export async function groupOutlets(mainId, outletIds = []) {
  const main = await FoodRestaurant.findById(mainId).select('_id parentRestaurantId').lean();
  if (!main) throw new NotFoundError('Main restaurant not found');
  if (main.parentRestaurantId) throw new ValidationError('Main restaurant is itself an outlet of another brand');
  const ids = [...new Set(outletIds.map(String))].filter((i) => i !== String(mainId) && mongoose.Types.ObjectId.isValid(i));
  if (!ids.length) throw new ValidationError('Select at least one outlet');
  // An outlet that already has its own outlets cannot become a branch (keeps the tree one level deep).
  const hasKids = await FoodRestaurant.exists({ parentRestaurantId: { $in: ids.map(oid) } });
  if (hasKids) throw new ValidationError('One of the selected restaurants already has outlets of its own');
  const res = await FoodRestaurant.collection.updateMany({ _id: { $in: ids.map(oid) } }, { $set: { parentRestaurantId: oid(mainId) }, $unset: { ownerPhoneLast10: '', ownerPhoneDigits: '' } });
  await shareGstWithOutlets(FoodRestaurant, main._id, RESTAURANT_GST);
  return { grouped: res.modifiedCount };
}

export async function ungroupOutlet(outletId) {
  const doc = await FoodRestaurant.findById(outletId);
  if (!doc || !doc.parentRestaurantId) throw new ValidationError('Not an outlet');
  const phone = doc.ownerPhone;
  doc.parentRestaurantId = undefined;
  try { await doc.save(); } catch (e) { throw new ValidationError(`Cannot detach: phone ${phone} is used by the main restaurant (${e.message})`); }
  return { ok: true };
}

/** Copy dishes (not ratings) from one outlet to another of the same owner; dishes with the same name are skipped. */
export async function copyMenu(activeId, fromId, toId) {
  if (!fromId || !toId || String(fromId) === String(toId)) throw new ValidationError('Choose two different outlets');
  const ids = await assertSameGroup(activeId, fromId);
  if (!ids.includes(String(toId))) throw new ForbiddenError('This outlet does not belong to your account');
  const [src, existing] = await Promise.all([
    FoodItem.find({ restaurantId: oid(fromId) }).lean(),
    FoodItem.find({ restaurantId: oid(toId) }).select('name').lean(),
  ]);
  const have = new Set(existing.map((d) => String(d.name).trim().toLowerCase()));
  const rows = src.filter((d) => !have.has(String(d.name).trim().toLowerCase())).map((d) => {
    const { _id, createdAt, updatedAt, rating, totalRatings, ratingSum, displayRank, ...rest } = d;
    return { ...rest, restaurantId: oid(toId), rating: 0, totalRatings: 0 };
  });
  if (rows.length) await FoodItem.insertMany(rows);
  return { copied: rows.length, skipped: src.length - rows.length };
}

/** Owner lists more outlets while onboarding (names only); they are created on first approval. */
export async function savePlannedOutlets(restaurantId, names = []) {
  const clean = [...new Set((Array.isArray(names) ? names : []).map((n) => String(n?.restaurantName ?? n ?? '').trim()).filter(Boolean))].slice(0, 20);
  await FoodRestaurant.updateOne({ _id: oid(restaurantId), status: { $ne: 'approved' } }, clean.length ? { $set: { plannedOutlets: clean.map((restaurantName) => ({ restaurantName })) } } : { $unset: { plannedOutlets: 1 } });
  return { plannedOutlets: clean };
}

/** Called when a restaurant is first approved: turns its planned outlets into real, approved outlets. */
export async function createPlannedOutlets(restaurantId) {
  const doc = await FoodRestaurant.findById(restaurantId).select('plannedOutlets parentRestaurantId status').lean();
  if (!doc?.plannedOutlets?.length || doc.parentRestaurantId || doc.status !== 'approved') return [];
  const made = [];
  for (const p of doc.plannedOutlets) {
    try { made.push(await addOutlet(restaurantId, { restaurantName: p.restaurantName }, { byAdmin: true })); }
    catch { /* a name clash or similar: skip this one, the admin can add it by hand */ }
  }
  await FoodRestaurant.updateOne({ _id: oid(restaurantId) }, { $unset: { plannedOutlets: 1 } });
  return made;
}

/** Owner removes an outlet that is still waiting for approval or was rejected (never one that has run). */
export async function removeOutlet(activeId, outletId) {
  await assertSameGroup(activeId, outletId);
  const doc = await FoodRestaurant.findById(outletId).select('parentRestaurantId status').lean();
  if (!doc?.parentRestaurantId) throw new ValidationError('The main restaurant cannot be removed here');
  if (!['pending', 'rejected'].includes(doc.status)) throw new ValidationError('Only an outlet that is pending or rejected can be removed');
  await FoodRestaurant.deleteOne({ _id: oid(outletId) });
  return { ok: true };
}

const OUTLET_EDIT_FIELDS = 'restaurantName profileImage menuImages status rejectionReason adminRemarks parentRestaurantId';

/** What an owner may change on a rejected / pending outlet: its name, pictures and hours (nothing else). */
export async function getOutletForEdit(activeId, outletId) {
  await assertSameGroup(activeId, outletId);
  const d = await FoodRestaurant.findById(outletId).select(OUTLET_EDIT_FIELDS).lean();
  if (!d?.parentRestaurantId) throw new ValidationError('Only an outlet can be edited here');
  const timings = (await getOutletTimingsForRestaurant(outletId).catch(() => null))?.outletTimings;
  return {
    id: String(d._id),
    restaurantName: d.restaurantName,
    profileImage: d.profileImage || '',
    menuImages: d.menuImages || [],
    status: d.status,
    rejectionReason: d.status === 'rejected' ? (d.rejectionReason || d.adminRemarks || '') : '',
    outletTimings: timings,
  };
}

/** Owner fixes a rejected outlet and sends it again for approval. */
export async function resubmitOutlet(activeId, outletId, body = {}) {
  await assertSameGroup(activeId, outletId);
  const doc = await FoodRestaurant.findById(outletId);
  if (!doc?.parentRestaurantId) throw new ValidationError('Only an outlet can be edited here');
  if (!['rejected', 'pending'].includes(doc.status)) throw new ValidationError('This outlet is already approved; edit it from its own panel');
  const name = String(body.restaurantName || '').trim();
  if (!name) throw new ValidationError('Outlet name is required');
  const clash = await FoodRestaurant.findOne({ _id: { $ne: doc._id }, restaurantNameNormalized: name.toLowerCase().replace(/\s+/g, ' '), $or: [{ _id: doc.parentRestaurantId }, { parentRestaurantId: doc.parentRestaurantId }] }).select('_id').lean();
  if (clash) throw new ValidationError('You already have an outlet with this name');
  doc.restaurantName = name;
  if (body.profileImage) doc.profileImage = String(body.profileImage?.url || body.profileImage);
  if (Array.isArray(body.menuImages) && body.menuImages.length) doc.menuImages = body.menuImages.map((m) => String(m?.url || m)).filter(Boolean);
  doc.status = 'pending';
  doc.onboardingStatus = 'SUBMITTED';
  doc.pendingUpdateReason = 'New Outlet';
  doc.rejectionReason = undefined;
  doc.adminRemarks = undefined;
  doc.rejectedAt = undefined;
  doc.rejectionStep = undefined;
  await doc.save();
  if (body.outletTimings && typeof body.outletTimings === 'object') await upsertOutletTimingsForRestaurant(doc._id, body.outletTimings);
  return { id: String(doc._id), status: doc.status };
}
