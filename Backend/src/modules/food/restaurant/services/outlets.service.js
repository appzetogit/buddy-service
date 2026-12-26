import mongoose from 'mongoose';
import { FoodRestaurant } from '../models/restaurant.model.js';
import { ValidationError, ForbiddenError, NotFoundError } from '../../../../core/auth/errors.js';
import { updateRestaurantAcceptingOrders } from './restaurant.service.js';
import { FoodItem } from '../../admin/models/food.model.js';
import { upsertOutletTimingsForRestaurant } from './outletTimings.service.js';

const oid = (v) => new mongoose.Types.ObjectId(String(v));

const LIST_FIELDS = 'restaurantName status isAcceptingOrders isActive parentRestaurantId profileImage area city addressLine1 location.addressLine1 location.area location.city';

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
  'cuisines', 'estimatedDeliveryTime', 'prepTime', 'packagingFee',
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
    ...(body.profileImage ? { profileImage: String(body.profileImage?.url || body.profileImage) } : {}),
    ...(Array.isArray(body.menuImages) && body.menuImages.length
      ? { menuImages: body.menuImages.map((m) => String(m?.url || m)).filter(Boolean) }
      : {}),
    // Admin-made outlets go live at once; an owner's own outlet waits for admin approval.
    ...(byAdmin
      ? { status: 'approved', approvedAt: new Date(), isAcceptingOrders: true, onboardingStatus: 'APPROVED' }
      : { status: 'pending', isAcceptingOrders: false, onboardingStatus: 'SUBMITTED', pendingUpdateReason: 'New Outlet' }),
  });
  const doc = await FoodRestaurant.create(data);
  // Own opening/closing hours for this outlet (everything else follows the main restaurant).
  if (body.outletTimings && typeof body.outletTimings === 'object') {
    await upsertOutletTimingsForRestaurant(doc._id, body.outletTimings);
  }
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
