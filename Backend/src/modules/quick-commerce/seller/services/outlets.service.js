import mongoose from 'mongoose';
import { Seller } from '../models/seller.model.js';
import { parseOpeningHoursRange } from '../../utils/timeFormat.helpers.js';
import { ValidationError, ForbiddenError, NotFoundError } from '../../../../core/auth/errors.js';

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

const LIST_FIELDS = 'shopName name approved approvalStatus approvalNotes isAcceptingOrders isActive parentSellerId shopInfo.shopImage shopInfo.openingHours location.address location.formattedAddress';

/** Main seller id of the group this seller belongs to. */
export async function getGroupRootId(sellerId) {
  const doc = await Seller.findById(sellerId).select('parentSellerId').lean();
  if (!doc) return null;
  return String(doc.parentSellerId || doc._id);
}

/** All outlet ids (main + branches) of the owner this seller belongs to. */
export async function getOutletIds(sellerId) {
  const root = await getGroupRootId(sellerId);
  if (!root) return [String(sellerId)];
  const docs = await Seller.find({ $or: [{ _id: oid(root) }, { parentSellerId: oid(root) }] }).select('_id').lean();
  return docs.map((d) => String(d._id));
}

export async function assertSameGroup(activeId, targetId) {
  const ids = await getOutletIds(activeId);
  if (!ids.includes(String(targetId))) throw new ForbiddenError('This outlet does not belong to your account');
  return ids;
}

/** Unreadable hours count as always open, so they are refused (same rule as the seller profile). */
const readHours = (value) => {
  const hours = String(value).trim();
  if (hours && !parseOpeningHoursRange(hours)) throw new ValidationError('Opening hours must look like 9:00 AM - 10:00 PM');
  return hours;
};

const statusOf = (d) => d.approvalStatus || (d.approved === false ? 'pending' : 'approved');

export async function listOutlets(activeId) {
  const ids = await getOutletIds(activeId);
  const docs = await Seller.find({ _id: { $in: ids.map(oid) } }).select(LIST_FIELDS).sort({ createdAt: 1 }).lean();
  return docs.map((d) => ({
    id: String(d._id),
    name: d.shopName || d.name || 'Store',
    status: statusOf(d),
    rejectionReason: statusOf(d) === 'rejected' ? (d.approvalNotes || '') : '',
    isAcceptingOrders: d.isAcceptingOrders !== false,
    isMain: !d.parentSellerId,
    isActive: String(d._id) === String(activeId),
    address: d.location?.formattedAddress || d.location?.address || '',
    shopImage: d.shopInfo?.shopImage || '',
    openingHours: d.shopInfo?.openingHours || '',
  }));
}

export async function setOutletAvailability(activeId, targetId, value) {
  await assertSameGroup(activeId, targetId);
  const seller = await Seller.findByIdAndUpdate(targetId, { $set: { isAcceptingOrders: !!value } }, { new: true }).select('isAcceptingOrders').lean();
  if (!seller) throw new NotFoundError('Outlet not found');
  if (value) {
    // Orders customers placed while the store was paused go out now (same as the single-store switch).
    const { activateOrdersWaitingForShops } = await import('../../services/quickOrderFlows.service.js');
    void activateOrdersWaitingForShops({ sellerId: seller._id }).catch(() => {});
  }
  return { isAcceptingOrders: seller.isAcceptingOrders !== false };
}

export async function setAllOutletsAvailability(activeId, value) {
  const ids = await getOutletIds(activeId);
  const results = [];
  for (const id of ids) {
    try { await setOutletAvailability(activeId, id, value); results.push({ id, ok: true }); }
    catch (e) { results.push({ id, ok: false, message: e.message }); }
  }
  return results;
}

/** Each outlet has its own business categories (customers filter shops by them). undefined = keep as is. */
async function applyCategories(sellerId, ids) {
  if (!Array.isArray(ids)) return;
  const { setSellerBusinessCategories } = await import('../../services/businessCategory.service.js');
  try { await setSellerBusinessCategories(sellerId, ids); } catch (e) { throw new ValidationError(e.message); }
}

const plain = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const dropId = (o) => { if (o && typeof o === 'object') delete o._id; return o; };

async function assertFreeName(rootId, name, exceptId) {
  const ids = await getOutletIds(rootId);
  const docs = await Seller.find({ _id: { $in: ids.map(oid), ...(exceptId ? { $ne: oid(exceptId) } : {}) } }).select('shopName').lean();
  if (docs.some((d) => norm(d.shopName) === norm(name))) throw new ValidationError('You already have an outlet with this name');
}

/**
 * Creates an extra outlet under the owner's main seller. Owner, bank, documents, zone and location
 * come from the main seller; only the name, shop picture and opening hours are the outlet's own.
 * An owner's outlet waits for admin approval; one made by admin is live at once.
 */
export async function addOutlet(activeId, body = {}, { byAdmin = false } = {}) {
  const rootId = await getGroupRootId(activeId);
  const main = await Seller.findById(rootId).lean();
  if (!main) throw new NotFoundError('Seller not found');
  if (main.approvalStatus !== 'approved' && main.approved !== true) throw new ValidationError('Your main store must be approved before adding outlets');
  const name = String(body.shopName || '').trim();
  if (!name) throw new ValidationError('Outlet name is required');
  if (!/^[A-Za-z0-9][A-Za-z0-9 &.,'()\-]{1,79}$/.test(name) || !/[A-Za-z]/.test(name)) throw new ValidationError('Outlet name must have letters (2-80 characters, no special symbols)');
  await assertFreeName(rootId, name);

  const shopInfo = dropId(plain(main.shopInfo) || {});
  if (body.shopImage) shopInfo.shopImage = String(body.shopImage);
  if (body.openingHours) shopInfo.openingHours = readHours(body.openingHours);

  const data = {
    name: main.name,
    shopName: name,
    phone: main.phone,
    parentSellerId: oid(rootId),
    isVerified: true,
    role: 'SELLER',
    location: dropId(plain(main.location)),
    bankInfo: dropId(plain(main.bankInfo)),
    documents: dropId(plain(main.documents)),
    shopInfo,
    businessCategoryIds: main.businessCategoryIds || [],
    docsHold: !!main.docsHold,
    partnerPolicyAcceptance: dropId(plain(main.partnerPolicyAcceptance)),
    // Same devices: the owner also gets this outlet's approval and order alerts.
    fcmTokens: main.fcmTokens || [],
    fcmTokenMobile: main.fcmTokenMobile || [],
    onboardingSubmitted: true,
    ...(byAdmin
      ? { approved: true, approvalStatus: 'approved', wasEverApproved: true, approvedAt: new Date(), isAcceptingOrders: false }
      : { approved: false, approvalStatus: 'pending', isAcceptingOrders: false }),
  };
  const doc = await Seller.create(data);
  try { await applyCategories(doc._id, body.businessCategoryIds); } catch (e) { await Seller.deleteOne({ _id: doc._id }); throw e; }
  return { id: String(doc._id), name: doc.shopName, status: doc.approvalStatus };
}

/** Copy the catalogue (not ratings, stock starts at 0) from one outlet to another; products with the same name are skipped. */
export async function copyCatalog(activeId, fromId, toId) {
  if (!fromId || !toId || String(fromId) === String(toId)) throw new ValidationError('Choose two different outlets');
  const ids = await assertSameGroup(activeId, fromId);
  if (!ids.includes(String(toId))) throw new ForbiddenError('This outlet does not belong to your account');
  const col = mongoose.connection.collection('quick_products');
  const [src, existing] = await Promise.all([
    col.find({ sellerId: oid(fromId) }).toArray(),
    col.find({ sellerId: oid(toId) }).project({ name: 1, slug: 1, sku: 1 }).toArray(),
  ]);
  const haveName = new Set(existing.map((d) => norm(d.name)));
  const haveSlug = new Set(existing.map((d) => d.slug).filter(Boolean));
  const haveSku = new Set(existing.map((d) => d.sku).filter(Boolean));
  const rows = [];
  for (const d of src) {
    if (haveName.has(norm(d.name)) || haveSlug.has(d.slug) || (d.sku && haveSku.has(d.sku))) continue;
    // eslint-disable-next-line no-unused-vars
    const { _id, createdAt, updatedAt, rating, totalRatings, ratingSum, displayRank, clientRequestId, ...rest } = d;
    rows.push({
      ...rest,
      sellerId: oid(toId),
      stock: 0,
      variants: (d.variants || []).map((v) => ({ ...v, stock: 0 })),
      rating: 0,
      totalRatings: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
  if (rows.length) await col.insertMany(rows);
  return { copied: rows.length, skipped: src.length - rows.length };
}

/** Owner lists more outlets while onboarding (names only); they are created on first approval. */
export async function savePlannedOutlets(sellerId, names = []) {
  // Each entry: name (required) + optional hours, picture url, business category ids. A plain string is just a name.
  const seen = new Set();
  const clean = [];
  for (const n of Array.isArray(names) ? names : []) {
    const o = typeof n === 'string' ? { shopName: n } : (n || {});
    const shopName = String(o.shopName || '').trim();
    if (!shopName || seen.has(norm(shopName))) continue;
    seen.add(norm(shopName));
    clean.push({
      shopName,
      openingHours: String(o.openingHours || '').trim() || undefined,
      shopImage: String(o.shopImage || '').trim() || undefined,
      businessCategoryIds: Array.isArray(o.businessCategoryIds) ? o.businessCategoryIds.map(String) : undefined,
    });
  }
  const planned = clean.slice(0, 20);
  await Seller.updateOne({ _id: oid(sellerId), approvalStatus: { $ne: 'approved' }, parentSellerId: null }, planned.length ? { $set: { plannedOutlets: planned } } : { $unset: { plannedOutlets: 1 } });
  return { plannedOutlets: planned.map((p) => p.shopName) };
}

/** Called when a seller is first approved: turns its planned outlets into real, approved outlets. */
export async function createPlannedOutlets(sellerId) {
  const doc = await Seller.findById(sellerId).select('plannedOutlets parentSellerId approvalStatus').lean();
  if (!doc?.plannedOutlets?.length || doc.parentSellerId || doc.approvalStatus !== 'approved') return [];
  const made = [];
  for (const p of doc.plannedOutlets) {
    try { made.push(await addOutlet(sellerId, { shopName: p.shopName, openingHours: p.openingHours, shopImage: p.shopImage, businessCategoryIds: p.businessCategoryIds }, { byAdmin: true })); }
    catch { /* a name clash or similar: skip it, the admin can add it by hand */ }
  }
  await Seller.updateOne({ _id: oid(sellerId) }, { $unset: { plannedOutlets: 1 } });
  return made;
}

/** Owner removes an outlet that is still waiting for approval or was rejected (never one that has run). */
export async function removeOutlet(activeId, outletId) {
  await assertSameGroup(activeId, outletId);
  const doc = await Seller.findById(outletId).select('parentSellerId approvalStatus').lean();
  if (!doc?.parentSellerId) throw new ValidationError('The main store cannot be removed here');
  if (!['pending', 'rejected'].includes(doc.approvalStatus)) throw new ValidationError('Only an outlet that is pending or rejected can be removed');
  await Seller.deleteOne({ _id: oid(outletId) });
  return { ok: true };
}

/** What an owner may change on a rejected / pending outlet: its name, picture and hours (nothing else). */
export async function getOutletForEdit(activeId, outletId) {
  await assertSameGroup(activeId, outletId);
  const d = await Seller.findById(outletId).select('shopName shopInfo.shopImage shopInfo.openingHours approvalStatus approvalNotes parentSellerId businessCategoryIds').lean();
  if (!d?.parentSellerId) throw new ValidationError('Only an outlet can be edited here');
  return {
    id: String(d._id),
    shopName: d.shopName,
    shopImage: d.shopInfo?.shopImage || '',
    openingHours: d.shopInfo?.openingHours || '',
    businessCategoryIds: (d.businessCategoryIds || []).map(String),
    status: d.approvalStatus,
    rejectionReason: d.approvalStatus === 'rejected' ? (d.approvalNotes || '') : '',
  };
}

/** Owner fixes a rejected outlet and sends it again for approval. */
export async function resubmitOutlet(activeId, outletId, body = {}) {
  await assertSameGroup(activeId, outletId);
  const doc = await Seller.findById(outletId);
  if (!doc?.parentSellerId) throw new ValidationError('Only an outlet can be edited here');
  if (!['rejected', 'pending'].includes(doc.approvalStatus)) throw new ValidationError('This outlet is already approved; edit it from its own panel');
  const name = String(body.shopName || '').trim();
  if (!name) throw new ValidationError('Outlet name is required');
  await assertFreeName(doc.parentSellerId, name, doc._id);
  doc.shopName = name;
  if (body.shopImage) doc.shopInfo.shopImage = String(body.shopImage);
  if (body.openingHours) doc.shopInfo.openingHours = readHours(body.openingHours);
  doc.approved = false;
  doc.approvalStatus = 'pending';
  doc.approvalNotes = '';
  doc.rejectedAt = null;
  await doc.save();
  await applyCategories(doc._id, body.businessCategoryIds);
  return { id: String(doc._id), status: doc.approvalStatus };
}
