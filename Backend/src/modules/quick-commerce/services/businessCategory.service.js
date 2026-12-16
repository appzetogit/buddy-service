import mongoose from 'mongoose';
import { QuickHomeTile } from '../models/homeTile.model.js';
import { Seller } from '../seller/models/seller.model.js';

/**
 * Business categories = the admin-made cards of Marketplace > Fast Fav & More (quick_home_tiles).
 * A seller picks any number of them (seller.businessCategoryIds); the customer app lists the cards and, for a card,
 * the shops that picked it. These helpers are shared by the seller, admin and customer APIs.
 */

const toId = (value) => String(value?._id || value || '').trim();
const isId = (value) => mongoose.Types.ObjectId.isValid(toId(value));

export const toBusinessCategory = (tile) => ({
  id: String(tile._id),
  _id: String(tile._id),
  label: tile.label || '',
  subtitle: tile.subtitle || '',
  imageUrl: tile.imageUrl || '',
  sectionType: tile.sectionType || '',
  status: tile.status || 'active',
  sortOrder: Number(tile.sortOrder || 0),
});

/** Active cards, in the order the admin arranged them. */
export const listActiveBusinessCategories = async () => {
  const tiles = await QuickHomeTile.find({ status: 'active' }).sort({ sortOrder: 1, createdAt: 1 }).lean();
  return tiles.map(toBusinessCategory);
};

/** id -> category for any set of ids (inactive cards included, so a seller's existing choice never disappears). */
export const loadBusinessCategoryMap = async (ids = []) => {
  const clean = [...new Set((ids || []).map(toId).filter(isId))];
  if (!clean.length) return new Map();
  const tiles = await QuickHomeTile.find({ _id: { $in: clean } }).lean();
  return new Map(tiles.map((tile) => [String(tile._id), toBusinessCategory(tile)]));
};

/** The categories of one seller document (lean or hydrated), resolved to {id,label,imageUrl}. */
export const resolveSellerBusinessCategories = async (seller) => {
  const ids = (seller?.businessCategoryIds || []).map(toId).filter(isId);
  if (!ids.length) return [];
  const map = await loadBusinessCategoryMap(ids);
  return ids.map((id) => map.get(id)).filter(Boolean);
};

/** Replace a seller's categories with `categoryIds`. Only active cards can be chosen; unknown ids are rejected. */
export const setSellerBusinessCategories = async (sellerId, categoryIds = []) => {
  const requested = [...new Set((Array.isArray(categoryIds) ? categoryIds : []).map(toId).filter(Boolean))];
  const bad = requested.filter((id) => !isId(id));
  if (bad.length) {
    const error = new Error('One of the selected business categories is invalid');
    error.statusCode = 400;
    throw error;
  }
  const found = requested.length
    ? await QuickHomeTile.find({ _id: { $in: requested }, status: 'active' }).select('_id').lean()
    : [];
  if (found.length !== requested.length) {
    const error = new Error('One of the selected business categories is not available any more');
    error.statusCode = 400;
    throw error;
  }
  await Seller.updateOne({ _id: sellerId }, { $set: { businessCategoryIds: requested } });
  const map = await loadBusinessCategoryMap(requested);
  return requested.map((id) => map.get(id)).filter(Boolean);
};

/** Public filter: approved, active, not deleted sellers. */
export const PUBLIC_SELLER_FILTER = {
  docsHold: { $ne: true },
  approvalStatus: 'approved',
  isActive: true,
  accountStatus: 'active',
  isDeleted: { $ne: true },
};

/** How many live shops picked each card (optionally limited to some seller ids, e.g. the customer's zone). */
export const countShopsByBusinessCategory = async (sellerIds = null) => {
  const match = { ...PUBLIC_SELLER_FILTER, 'businessCategoryIds.0': { $exists: true } };
  // aggregate() does not cast ids, so make them ObjectIds
  if (Array.isArray(sellerIds)) match._id = { $in: sellerIds.filter(isId).map((id) => new mongoose.Types.ObjectId(toId(id))) };
  const rows = await Seller.aggregate([
    { $match: match },
    { $unwind: '$businessCategoryIds' },
    { $group: { _id: '$businessCategoryIds', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), Number(row.count) || 0]));
};

/** Admin: the shops (any approval state) that picked a card. */
export const listSellersOfBusinessCategory = async (categoryId) => {
  if (!isId(categoryId)) return [];
  const sellers = await Seller.find({ businessCategoryIds: new mongoose.Types.ObjectId(String(categoryId)), isDeleted: { $ne: true } })
    .select('_id shopName name phone phoneLast10 email approvalStatus isActive shopInfo.zoneName shopInfo.shopImage')
    .sort({ shopName: 1 })
    .lean();
  return sellers.map((seller) => ({
    id: String(seller._id),
    shopName: seller.shopName || seller.name || 'Store',
    ownerName: seller.name || '',
    phone: seller.phoneLast10 || seller.phone || '',
    email: seller.email || '',
    approvalStatus: seller.approvalStatus || 'approved',
    isActive: seller.isActive !== false,
    zoneName: seller.shopInfo?.zoneName || '',
    shopImage: seller.shopInfo?.shopImage || '',
  }));
};
