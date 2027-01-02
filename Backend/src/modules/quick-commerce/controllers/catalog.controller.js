import { byRank } from '../../../core/displayOrder/displayOrder.js';
import mongoose from 'mongoose';
import {
  countShopsByBusinessCategory,
  listActiveBusinessCategories,
  loadBusinessCategoryMap,
} from '../services/businessCategory.service.js';
import { QuickCategory } from '../models/category.model.js';
import { QuickProduct } from '../models/product.model.js';
import { QuickReview } from '../models/review.model.js';
import { SellerCoupon } from '../models/sellerCoupon.model.js';
import { QuickOrder } from '../models/order.model.js';
import { FoodUser } from '../../../core/users/user.model.js';
import { Seller } from '../seller/models/seller.model.js';
import {
  getQuickCategories,
  getQuickCoupons,
  getQuickExperienceSections,
  getQuickHeroConfig,
  getQuickOfferSections,
  getQuickOffers,
  getQuickSettings,
  getQuickHomeTiles,
  getQuickHomeHeadings,
} from '../services/content.service.js';
import {
  isQuickCouponCurrentlyValid,
  isQuickCouponExpired,
  isQuickCouponNotStarted,
} from '../utils/coupon.helpers.js';
import {
  assertQuickSellerCouponUsageAvailable,
} from '../utils/sellerCouponUsage.helpers.js';
import {
  escapeRegex,
  publicProductVisibilityFilter,
} from '../utils/productVisibility.helpers.js';
import { isStoreCurrentlyOpen } from '../utils/timeFormat.helpers.js';
import {
  resolveZoneCatalogScope,
  buildZoneProductFilter,
  toZoneServiceMeta,
  filterSectionsByZoneSellers,
} from '../services/zoneCatalogScope.service.js';

const setNoCache = (res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
};

const setPublicCache = (res, maxAge = 300) => {
  res.set('Cache-Control', `public, max-age=${maxAge}`);
};

/** Zone-scoped responses must not be shared across users/locations. */
const setPrivateCache = (res, maxAge = 30) => {
  res.set('Cache-Control', `private, max-age=${maxAge}`);
};

const parseRequestCoords = (req = {}) => {
  const rawLat = req.query?.lat ?? req.query?.latitude;
  const rawLng = req.query?.lng ?? req.query?.longitude;
  // Empty string must not become Number('') === 0 (null island).
  if (rawLat === undefined || rawLat === null || rawLat === '' ||
      rawLng === undefined || rawLng === null || rawLng === '') {
    return { lat: null, lng: null };
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  return {
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };
};

const approvedOrLegacyFilter = {
  $and: [
    {
      $or: [
        { approvalStatus: 'approved' },
        { approvalStatus: { $exists: false } },
      ],
    },
  ],
};

const publicCategoryFilter = {
  $and: [
    {
      $or: [
        { status: 'active' },
        { status: { $exists: false } },
        { isActive: true },
        { isActive: { $exists: false } },
      ],
    },
    {
      $or: [
        { type: { $ne: 'subcategory' } },
        approvedOrLegacyFilter,
      ],
    },
  ],
};

const publicProductFilter = publicProductVisibilityFilter;

export const fetchCategoryProductCounts = async (productQuery) => {
  try {
    const counts = await QuickProduct.aggregate([
      { $match: productQuery },
      {
        $project: {
          catIds: {
            $setUnion: [
              { $cond: [{ $ifNull: ['$headerId', false] }, ['$headerId'], []] },
              { $cond: [{ $ifNull: ['$categoryId', false] }, ['$categoryId'], []] },
              { $cond: [{ $ifNull: ['$subcategoryId', false] }, ['$subcategoryId'], []] },
            ],
          },
        },
      },
      { $unwind: '$catIds' },
      {
        $group: {
          _id: '$catIds',
          count: { $sum: 1 },
        },
      },
    ]);

    const countMap = new Map();
    for (const row of counts) {
      if (row._id) {
        countMap.set(String(row._id), Number(row.count) || 0);
      }
    }
    return countMap;
  } catch (err) {
    console.error('[quick-commerce] fetchCategoryProductCounts error:', err);
    return new Map();
  }
};

export const propagateCategoryProductCounts = (countMap, categories = []) => {
  const propagated = new Map(countMap);
  if (!Array.isArray(categories) || !categories.length) return propagated;

  const parentChildMap = new Map();
  for (const cat of categories) {
    if (cat.parentId) {
      const pId = String(cat.parentId);
      if (!parentChildMap.has(pId)) parentChildMap.set(pId, []);
      parentChildMap.get(pId).push(String(cat._id || cat.id));
    }
  }

  // Ensure parent/header categories include all items under their children
  for (let pass = 0; pass < 3; pass++) {
    for (const [pId, childIds] of parentChildMap.entries()) {
      const pCount = propagated.get(pId) || 0;
      const childrenSum = childIds.reduce((sum, cId) => sum + (propagated.get(cId) || 0), 0);
      if (childrenSum > pCount) {
        propagated.set(pId, childrenSum);
      }
    }
  }

  return propagated;
};

const mapCategory = (category, productCount = 0) => {
  // Do not default missing type to 'header' — that makes mid-level nodes
  // incorrectly become the GST/commission authority.
  const type = category.type || 'category';
  const result = {
    id: category._id,
    _id: category._id,
    name: category.name,
    slug: category.slug,
    image: category.image || '',
    status: category.status || (category.isActive ? 'active' : 'inactive'),
    type,
    parentId: category.parentId || null,
    color: category.accentColor || category.headerColor || '#0c831f',
    productCount: Number(productCount ?? category.productCount ?? 0),
  };

  // Fees / icon / headerColor are header-only (source of truth for pricing + nav theme).
  if (type === 'header') {
    result.iconId = category.iconId || '';
    result.headerColor = category.headerColor || category.accentColor || '#0c831f';
    result.handlingFees = Number(category.handlingFees || 0);
    result.adminCommission = Number(category.adminCommission || 0);
    result.commission = Number(category.adminCommission || 0);
    result.gst = Number(category.gst || 0);
    result.returnsEnabled = category.returnsEnabled !== false;
    result.returnWindowHours = Number(category.returnWindowHours || 72);
    result.businessType = category.businessType || 'quick_commerce';
  }

  return result;
};

const buildSellerMap = async (products = []) => {
  const sellerIds = [...new Set(
    products
      .map((product) => String(product?.sellerId || '').trim())
      .filter(Boolean)
  )];

  if (!sellerIds.length) return {};

  const sellers = await Seller.find({ _id: { $in: sellerIds } })
    .select('_id shopName name shopInfo.openingHours isAcceptingOrders')
    .lean();

  return sellers.reduce((acc, seller) => {
    acc[String(seller._id)] = seller;
    return acc;
  }, {});
};

const toMoney = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/** List price (MRP) + selling price for storefront, tolerant of legacy bad mrp/sale swaps. */
const resolveStorefrontPricing = ({ price, salePrice, mrp } = {}) => {
  const listCandidate = Math.max(toMoney(price), toMoney(salePrice), toMoney(mrp));
  const base = toMoney(price);
  const sale = toMoney(salePrice);
  const sell =
    sale > 0 && listCandidate > 0 && sale < listCandidate
      ? sale
      : base || sale || listCandidate;

  return {
    price: base || sell,
    salePrice: sale,
    mrp: listCandidate || sell,
    originalPrice: listCandidate || sell,
    displayPrice: sell || base,
  };
};

const mapPublicVariant = (variant = {}) => {
  const pricing = resolveStorefrontPricing({
    price: variant.price,
    salePrice: variant.salePrice,
    mrp: variant.mrp,
  });
  const mapped = {
    _id: variant._id,
    id: variant._id || variant.id,
    name: variant.name || '',
    price: pricing.displayPrice,
    salePrice: pricing.salePrice,
    originalPrice: pricing.originalPrice,
    mrp: pricing.mrp,
    stock: Math.max(0, Number(variant.stock || 0)),
    sku: variant.sku || '',
  };
  if (variant.strength) mapped.strength = variant.strength;
  if (variant.packType) mapped.packType = variant.packType;
  if (Number(variant.packQuantity) > 0) mapped.packQuantity = Number(variant.packQuantity);
  if (variant.unit) mapped.unit = variant.unit;
  if (Array.isArray(variant.images) && variant.images.length) {
    mapped.images = variant.images.filter(Boolean);
  }
  return mapped;
};

const mapProduct = (product, sellerMap = {}) => {
  const seller = sellerMap[String(product?.sellerId || '')] || null;
  const mappedVariants = Array.isArray(product.variants)
    ? product.variants.map(mapPublicVariant)
    : [];
  const firstVariant =
    mappedVariants.find((variant) => Number(variant.stock || 0) > 0) ||
    mappedVariants[0] ||
    null;
  const pricing = resolveStorefrontPricing(
    firstVariant
      ? {
          price: firstVariant.price,
          salePrice: firstVariant.salePrice,
          mrp: firstVariant.originalPrice || firstVariant.mrp,
        }
      : {
          price: product.price,
          salePrice: product.salePrice,
          mrp: product.mrp,
        },
  );
  const weight = firstVariant?.name || product.weight || '';
  const unit = product.unit || weight || '';
  const displayStock = firstVariant
    ? Number(firstVariant.stock || 0)
    : Number(product.stock || 0);
  const openingHours = seller?.shopInfo?.openingHours || '';
  const isShopOpen = seller?.isAcceptingOrders !== false && isStoreCurrentlyOpen(openingHours);

  return {
    id: product._id,
    _id: product._id,
    name: product.name,
    slug: product.slug,
    sku: product.sku || '',
    image: product.mainImage || product.image,
    mainImage: product.mainImage || product.image,
    galleryImages: Array.isArray(product.galleryImages) ? product.galleryImages : [],
    categoryId: product.categoryId,
    subcategoryId: product.subcategoryId || null,
    headerId: product.headerId || null,
    // Storefront cards/detail use first variant pricing when variants exist.
    price: pricing.displayPrice,
    salePrice: pricing.salePrice,
    mrp: pricing.mrp,
    originalPrice: pricing.originalPrice,
    packingFee: Number(product.packingFee || 0),
    weight,
    unit,
    stock: displayStock,
    totalStock: Number(product.stock || 0),
    lowStockAlert: Number(product.lowStockAlert ?? 5),
    status: product.status || (product.isActive ? 'active' : 'inactive'),
    brand: product.brand || '',
    description: product.description || '',
    tags: Array.isArray(product.tags) ? product.tags : [],
    variants: mappedVariants,
    deliveryTime: product.deliveryTime || '10 mins',
    rating: product.rating,
    badge: product.badge,
    approvalStatus: product.approvalStatus || 'approved',
    sellerId: product.sellerId || seller?._id || null,
    seller: seller
      ? {
          _id: seller._id,
          id: seller._id,
          name: seller.name || '',
          shopName: seller.shopName || seller.name || 'Store',
          openingHours,
          shopInfo: { openingHours },
        }
      : null,
    storeName: seller?.shopName || seller?.name || '',
    restaurantName: seller?.shopName || seller?.name || '',
    openingHours,
    isShopOpen,
  };
};

/** Lean product payload for homepage bootstrap (home cards only — detail page fetches full product). */
const mapBootstrapProduct = (product, sellerMap = {}) => {
  const full = mapProduct(product, sellerMap);
  return {
    id: full.id,
    _id: full._id,
    name: full.name,
    slug: full.slug,
    image: full.image,
    mainImage: full.mainImage,
    categoryId: full.categoryId,
    subcategoryId: full.subcategoryId,
    headerId: full.headerId,
    price: full.price,
    salePrice: full.salePrice,
    mrp: full.mrp,
    originalPrice: full.originalPrice,
    packingFee: full.packingFee,
    unit: full.unit,
    stock: full.stock,
    status: full.status,
    deliveryTime: full.deliveryTime,
    approvalStatus: full.approvalStatus,
    sellerId: full.sellerId,
    storeName: full.storeName,
    restaurantName: full.restaurantName,
    openingHours: full.openingHours,
    isShopOpen: full.isShopOpen,
    weight: full.weight,
    variants: full.variants,
    brand: full.brand,
    description: full.description,
    galleryImages: full.galleryImages,
    seller: full.seller
      ? {
          _id: full.seller._id,
          id: full.seller.id,
          name: full.seller.name,
          shopName: full.seller.shopName,
          openingHours: full.seller.openingHours,
        }
      : null,
  };
};

const slimCategoryRef = (item = {}, countMap = null) => ({
  _id: item._id,
  name: item.name,
  slug: item.slug,
  image: item.image || '',
  type: item.type || 'category',
  businessType: item.businessType || undefined,
  parentId: item.parentId || null,
  status: item.status || 'active',
  productCount: Number((countMap && countMap.get(String(item._id || item.id))) ?? item.productCount ?? 0),
});

/** Drop Mongo metadata + heavy nested category fields from experience sections. */
const slimBootstrapExperienceSection = (section = {}, countMap = null) => {
  const config = section.config && typeof section.config === 'object'
    ? { ...section.config }
    : {};

  if (config.categories?.items && Array.isArray(config.categories.items)) {
    config.categories = {
      ...config.categories,
      items: config.categories.items.map((cat) => slimCategoryRef(cat, countMap)),
    };
  }

  if (config.banners?.items && Array.isArray(config.banners.items)) {
    config.banners = {
      ...config.banners,
      items: config.banners.items.map((b) => ({
        imageUrl: b.imageUrl || '',
        title: b.title || '',
        subtitle: b.subtitle || '',
        linkType: b.linkType || '',
        linkValue: b.linkValue || '',
        status: b.status || 'active',
      })),
    };
  }

  if (config.products?.items && Array.isArray(config.products.items)) {
    config.products = {
      ...config.products,
      items: config.products.items.map((p) => ({
        _id: p._id || p.id,
        id: p.id || p._id,
        name: p.name,
        image: p.mainImage || p.image || '',
        price: p.price,
        salePrice: p.salePrice,
        mrp: p.mrp || p.originalPrice,
        sellerId: p.sellerId,
      })),
    };
  }

  return {
    _id: section._id,
    pageType: section.pageType,
    headerId: section.headerId ?? null,
    headerIds: Array.isArray(section.headerIds) ? section.headerIds : [],
    showOnAllTab: Boolean(section.showOnAllTab),
    displayType: section.displayType,
    title: section.title || '',
    status: section.status || 'active',
    config,
    order: Number(section.order) || 0,
  };
};

export const getHomeData = async (req, res) => {
  setPrivateCache(res, 30);
  const pageType = req.query?.pageType || 'home';
  const headerId = req.query?.headerId || null;
  const coords = parseRequestCoords(req);
  const zoneScope = await resolveZoneCatalogScope(coords);
  const zoneMeta = toZoneServiceMeta(zoneScope);
  const productQuery = buildZoneProductFilter(publicProductFilter, zoneScope.sellerIds);

  const [categories, products, settings, heroConfig, experienceSections, offerSections] = await Promise.all([
    getQuickCategories(),
    zoneScope.serviceAvailable
      ? QuickProduct.find(productQuery).sort({ displayRank: -1, createdAt: -1 }).limit(18).lean()
      : Promise.resolve([]),
    getQuickSettings(),
    getQuickHeroConfig({ pageType, headerId }),
    getQuickExperienceSections({ pageType, headerId }),
    getQuickOfferSections(),
  ]);
  const scopedExperience = filterSectionsByZoneSellers(experienceSections, zoneScope.sellerIds);
  const scopedOffers = filterSectionsByZoneSellers(offerSections, zoneScope.sellerIds);
  const sellerMap = await buildSellerMap(products);

  const fallbackHero = {
    title: 'Blinkit style quick delivery',
    subtitle: 'Groceries delivered in minutes',
    banners: {
      items: [
        {
          imageUrl: '/assets/ExperienceBanner.png',
          title: '',
          subtitle: '',
          linkType: 'none',
          linkValue: '',
          status: 'active',
        },
      ],
    },
    categoryIds: categories.slice(0, 5).map((category) => String(category._id)),
  };

  const resolvedHero = heroConfig
    ? {
        ...heroConfig,
        banners: heroConfig.banners || { items: [] },
        categoryIds: Array.isArray(heroConfig.categoryIds) ? heroConfig.categoryIds : [],
      }
    : fallbackHero;

  // No synthetic Best Sellers / fallback sections — only admin-configured experience sections.
  const resolvedSections = Array.isArray(scopedExperience) ? scopedExperience : [];

  const homeData = {
    settings: settings || {},
    categories: categories.map(mapCategory),
    bestSellers: products.map((product) => mapProduct(product, sellerMap)),
    hero: resolvedHero,
    sections: resolvedSections,
    offerSections: scopedOffers,
    ...zoneMeta,
  };

  // Partial returns for specialized frontend calls
  if (req.path.includes('/hero')) {
    return res.json({ success: true, result: resolvedHero });
  }

  if (req.path.includes('/experience')) {
    return res.json({ success: true, result: resolvedSections, ...zoneMeta });
  }

  if (req.path.includes('/offer-sections')) {
    return res.json({ success: true, results: scopedOffers, ...zoneMeta });
  }

  return res.json({
    success: true,
    result: homeData,
  });
};

// ─── Bootstrap endpoint — single request mein sab kuch ────────────────────────
// Ye naya endpoint 5 separate frontend calls ko 1 mein replace karta hai.
// Cache: 2 minutes (content.service.js mein already 5-min in-memory cache hai)
export const getBootstrapData = async (req, res) => {
  setPrivateCache(res, 30);

  try {
    const coords = parseRequestCoords(req);
    const zoneScope = await resolveZoneCatalogScope(coords);
    const zoneMeta = toZoneServiceMeta(zoneScope);
    const productQuery = buildZoneProductFilter(publicProductFilter, zoneScope.sellerIds);
    const hasCoords = coords.lat !== null && coords.lng !== null;
    const countQuery = hasCoords
      ? (zoneScope.serviceAvailable ? productQuery : null)
      : publicProductFilter;

    // Parallel fetch — content.service.js in-memory cache serves most of these.
    const [categories, products, heroConfig, experienceSections, offerSections, homeTiles, homeHeadings, rawCounts] = await Promise.all([
      getQuickCategories(),
      zoneScope.serviceAvailable
        ? QuickProduct.find(productQuery)
            .select('_id name slug mainImage image categoryId subcategoryId headerId price salePrice mrp packingFee unit weight stock status isActive approvalStatus deliveryTime rating badge sellerId variants brand description galleryImages')
            .sort({ displayRank: -1, createdAt: -1 })
            .limit(20)
            .lean()
        : Promise.resolve([]),
      getQuickHeroConfig({ pageType: 'home', headerId: null }),
      getQuickExperienceSections({ pageType: 'home', headerId: null }),
      zoneScope.serviceAvailable ? getQuickOfferSections() : Promise.resolve([]),
      getQuickHomeTiles({ status: 'active' }),
      getQuickHomeHeadings(),
      countQuery ? fetchCategoryProductCounts(countQuery) : Promise.resolve(new Map()),
    ]);

    const scopedExperience = filterSectionsByZoneSellers(experienceSections, zoneScope.sellerIds);
    const scopedOffers = filterSectionsByZoneSellers(offerSections, zoneScope.sellerIds);

    const sellerMap = products.length > 0 ? await buildSellerMap(products) : {};

    const resolvedHero = heroConfig
      ? {
          banners: {
            items: Array.isArray(heroConfig.banners?.items)
              ? heroConfig.banners.items.map((b) => ({
                  imageUrl: b.imageUrl || '',
                  title: b.title || '',
                  subtitle: b.subtitle || '',
                  linkType: b.linkType || '',
                  linkValue: b.linkValue || '',
                  status: b.status || 'active',
                }))
              : [],
          },
          categoryIds: Array.isArray(heroConfig.categoryIds) ? heroConfig.categoryIds : [],
        }
      : { banners: { items: [] }, categoryIds: [] };

    const categoryProductCounts = propagateCategoryProductCounts(rawCounts, categories);

    return res.json({
      success: true,
      result: {
        categories: categories.map((c) => mapCategory(c, categoryProductCounts.get(String(c._id)) || 0)),
        products: products.map((p) => mapBootstrapProduct(p, sellerMap)),
        heroConfig: resolvedHero,
        experienceSections: (scopedExperience.length ? scopedExperience : []).map((s) => slimBootstrapExperienceSection(s, categoryProductCounts)),
        offerSections: (scopedOffers || []).map((s) => slimBootstrapExperienceSection(s, categoryProductCounts)),
        // Admin → Fast Fav tiles. The model's fields are label / imageUrl / targetPath /
        // sortOrder; reading title / image / order sent every tile out blank.
        homeTiles: (homeTiles || []).map((tile) => ({
          _id: tile._id,
          title: tile.label || tile.title || '',
          subtitle: tile.subtitle || '',
          image: tile.imageUrl || tile.image || '',
          sectionType: tile.sectionType || 'fast_fav',
          targetPath: tile.targetPath || '',
          status: tile.status || 'active',
          order: Number(tile.sortOrder ?? tile.order) || 0,
        })),
        homeHeadings: homeHeadings || { fastFavHeading: 'Fast Fav', moreHeading: 'More' },
        ...zoneMeta,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Bootstrap fetch failed' });
  }
};

// ─── Lean experience endpoint — bina poora getHomeData chalaye ─────────────────
export const getExperienceSectionsLean = async (req, res) => {
  setPrivateCache(res, 30);
  try {
    const pageType = req.query?.pageType || 'home';
    const headerId = req.query?.headerId || null;
    const coords = parseRequestCoords(req);
    const zoneScope = await resolveZoneCatalogScope(coords);
    const zoneMeta = toZoneServiceMeta(zoneScope);
    if (process.env.DEBUG_QUICK_EXPERIENCE === 'true') {
      console.log('[quick-commerce] /experience incoming', {
        pageType,
        headerId,
        headerIdType: typeof headerId,
      });
    }
    const sections = await getQuickExperienceSections({ pageType, headerId });
    const scoped = filterSectionsByZoneSellers(sections, zoneScope.sellerIds);
    if (process.env.DEBUG_QUICK_EXPERIENCE === 'true') {
      console.log('[quick-commerce] /experience outgoing', {
        count: Array.isArray(scoped) ? scoped.length : 0,
        ids: Array.isArray(scoped) ? scoped.map((s) => String(s?._id)) : [],
        displayTypes: Array.isArray(scoped) ? scoped.map((s) => s?.displayType) : [],
        titles: Array.isArray(scoped) ? scoped.map((s) => s?.title) : [],
      });
    }
    return res.json({ success: true, result: scoped, ...zoneMeta });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Failed to fetch experience sections' });
  }
};

// ─── Lean hero endpoint — bina poora getHomeData chalaye ──────────────────────
export const getHeroConfigLean = async (req, res) => {
  setPublicCache(res, 60); // short TTL so admin hero edits appear quickly
  try {
    const pageType = req.query?.pageType || 'home';
    const headerId = req.query?.headerId || null;
    const heroConfig = await getQuickHeroConfig({ pageType, headerId });
    const resolved = heroConfig
      ? {
          ...heroConfig,
          banners: heroConfig.banners || { items: [] },
          categoryIds: Array.isArray(heroConfig.categoryIds) ? heroConfig.categoryIds : [],
        }
      : { banners: { items: [] }, categoryIds: [] };
    return res.json({ success: true, result: resolved });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Failed to fetch hero config' });
  }
};

// ─── Lean offer-sections endpoint — bina poora getHomeData chalaye ────────────
export const getOfferSectionsLean = async (req, res) => {
  setPrivateCache(res, 30);
  try {
    const coords = parseRequestCoords(req);
    const zoneScope = await resolveZoneCatalogScope(coords);
    const zoneMeta = toZoneServiceMeta(zoneScope);
    const offerSections = await getQuickOfferSections();
    const scoped = filterSectionsByZoneSellers(offerSections, zoneScope.sellerIds);
    return res.json({ success: true, results: scoped || [], ...zoneMeta });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Failed to fetch offer sections' });
  }
};

export const getHomeTilesLean = async (_req, res) => {
  setPublicCache(res, 60);
  try {
    const [homeTiles, homeHeadings] = await Promise.all([
      getQuickHomeTiles({ status: 'active' }),
      getQuickHomeHeadings(),
    ]);
    return res.json({
      success: true,
      results: homeTiles || [],
      headings: homeHeadings || { fastFavHeading: 'Fast Fav', moreHeading: 'More' },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Failed to fetch home tiles' });
  }
};

export const getCoupons = async (req, res) => {
  setNoCache(res);
  try {
    const adminCoupons = await getQuickCoupons();
    let results = (Array.isArray(adminCoupons) ? adminCoupons : []).map((c) => {
      const discountType = String(c.discountType || '').toLowerCase();
      const title =
        discountType === 'percent' || discountType === 'percentage'
          ? `${c.discountValue}% OFF`
          : discountType === 'free_delivery'
            ? 'Free Delivery'
            : `₹${c.discountValue || c.discount || 0} OFF`;
      return {
        ...c,
        id: c._id || c.id,
        code: c.code,
        title: c.title || title,
        description: c.description || title,
        discountType: c.discountType || (discountType === 'free_delivery' ? 'free_delivery' : discountType || 'fixed'),
        discountValue: Number(c.discountValue ?? c.discount ?? 0),
        maxDiscount: Number(c.maxDiscount || c.maxDiscountValue || 0),
        minOrderValue: Number(c.minOrderValue || c.minOrder || 0),
        isSellerCoupon: false,
        couponSource: 'admin',
      };
    });

    const sellerIdParams = []
      .concat(req.query?.sellerId || [])
      .concat(req.query?.sellerIds || [])
      .flatMap((value) => String(value || '').split(','))
      .map((value) => String(value || '').trim())
      .filter((value) => value && value !== 'quick-commerce' && mongoose.Types.ObjectId.isValid(value));

    let uniqueSellerIds = [...new Set(sellerIdParams)];

    // Fallback: resolve sellerIds from productIds when cart lines omit sellerId
    if (uniqueSellerIds.length === 0) {
      const productIdParams = []
        .concat(req.query?.productId || [])
        .concat(req.query?.productIds || [])
        .flatMap((value) => String(value || '').split(','))
        .map((value) => String(value || '').trim().split('::')[0])
        .filter((value) => value && mongoose.Types.ObjectId.isValid(value));

      if (productIdParams.length > 0) {
        const products = await QuickProduct.find({
          _id: { $in: productIdParams.map((id) => new mongoose.Types.ObjectId(id)) },
        })
          .select('sellerId')
          .lean();

        uniqueSellerIds = [
          ...new Set(
            products
              .map((product) => String(product?.sellerId || '').trim())
              .filter((id) => id && mongoose.Types.ObjectId.isValid(id)),
          ),
        ];
      }
    }

    if (uniqueSellerIds.length > 0) {
      const { SellerCoupon } = await import('../models/sellerCoupon.model.js');
      const now = new Date();
      // Fetch approved/active seller coupons, then apply calendar-day validity in JS.
      // Date-only UTC midnight values break Mongo startOfDay comparisons in IST.
      const sellerCoupons = await SellerCoupon.find({
        sellerId: {
          $in: uniqueSellerIds.map((id) => new mongoose.Types.ObjectId(id)),
        },
        status: 'Approved',
        isActive: { $ne: false },
      }).lean();

      const mappedSellerCoupons = sellerCoupons
        .filter((coupon) => isQuickCouponCurrentlyValid(coupon, now))
        .map((c) => {
          const discountType = String(c.discountType || '').toLowerCase();
          const title =
            discountType === 'percent' || discountType === 'percentage'
              ? `${c.discountValue}% OFF`
              : discountType === 'free_delivery'
                ? 'Free Delivery'
                : `₹${c.discountValue} FLAT OFF`;
          return {
            ...c,
            id: c._id,
            code: c.code,
            minOrderValue: c.minOrderValue,
            discountType: c.discountType,
            discountValue: Number(c.discountValue || 0),
            maxDiscount: Number(c.maxDiscount || c.maxDiscountValue || 0),
            title,
            description: c.description || title,
            validTill: c.validTill,
            isSellerCoupon: true,
            couponSource: 'seller',
          };
        });

      results = [...results, ...mappedSellerCoupons];
    }

    return res.json({ success: true, results, result: results });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch coupons' });
  }
};

export const applyCoupon = async (req, res) => {
  setNoCache(res);
  const { code, cartTotal, items } = req.body;
  const consumerContext = {
    userId: req.user?.userId || req.body?.customerId || req.body?.userId || null,
    sessionId: String(req.headers['x-quick-session'] || req.body?.sessionId || '').trim(),
  };

  if (!code) {
    return res.status(400).json({ success: false, message: 'Coupon code is required' });
  }

  const explicitSource = String(req.body?.couponSource || req.body?.source || '').toLowerCase();

  let coupon = null;

  // 1. Check seller coupon first if not explicitly admin
  if (explicitSource !== 'admin') {
    let sellerId = null;
    if (Array.isArray(items) && items.length > 0) {
      const firstItem = items.find(
        (item) =>
          item.sellerId ||
          item.seller?._id ||
          item.sellerId?._id ||
          item.quickStoreId ||
          item.storeId,
      );
      sellerId =
        firstItem?.sellerId?._id ||
        firstItem?.sellerId ||
        firstItem?.seller?._id ||
        firstItem?.quickStoreId ||
        firstItem?.storeId;
      if (sellerId && typeof sellerId === 'object') {
        sellerId = sellerId._id || sellerId.id || null;
      }
      sellerId = sellerId ? String(sellerId).trim() : null;
      if (sellerId === 'quick-commerce') sellerId = null;
    }

    if (sellerId && mongoose.Types.ObjectId.isValid(sellerId)) {
      const { SellerCoupon } = await import('../models/sellerCoupon.model.js');
      const now = new Date();
      const sellerCoupon = await SellerCoupon.findOne({
        sellerId: new mongoose.Types.ObjectId(sellerId),
        code: String(code).toUpperCase().trim(),
        status: 'Approved',
        isActive: { $ne: false },
      }).lean();

      if (sellerCoupon && isQuickCouponCurrentlyValid(sellerCoupon, now)) {
        coupon = {
          ...sellerCoupon,
          code: sellerCoupon.code,
          minOrderValue: sellerCoupon.minOrderValue,
          validTill: sellerCoupon.validTill,
          isSellerCoupon: true,
        };
      }
    }
  }

  // 2. Check admin coupon if not found and not explicitly restaurant/seller
  if (!coupon && explicitSource !== 'restaurant' && explicitSource !== 'seller') {
    const adminCoupons = await getQuickCoupons();
    coupon = adminCoupons.find(
      (c) => String(c.code || '').toUpperCase() === String(code).toUpperCase()
    );
  }

  if (!coupon) {
    return res.status(404).json({ success: false, message: 'Coupon not found or expired' });
  }

  if (coupon.isSellerCoupon) {
    try {
      await assertQuickSellerCouponUsageAvailable(coupon, consumerContext);
    } catch (usageErr) {
      return res.status(400).json({
        success: false,
        message: usageErr?.message || 'This coupon cannot be used right now',
      });
    }
  }

  if (!isQuickCouponCurrentlyValid(coupon)) {
    if (isQuickCouponExpired(coupon)) {
      return res.status(400).json({ success: false, message: 'This coupon has expired' });
    }
    if (isQuickCouponNotStarted(coupon)) {
      return res.status(400).json({ success: false, message: 'This coupon is not active yet' });
    }
    return res.status(400).json({ success: false, message: 'This coupon is not active' });
  }

  const minOrder = Number(coupon.minOrderValue || coupon.minOrder || 0);
  const total = Number(cartTotal || 0);
  if (minOrder > 0 && total < minOrder) {
    return res.status(400).json({
      success: false,
      message: `Minimum order value of ₹${minOrder} required for this coupon`,
    });
  }

  // Calculate discount
  let discountAmount = 0;
  const discountType = String(coupon.discountType || 'flat').toLowerCase();
  const discountValue = Number(coupon.discountValue || coupon.discount || 0);
  const maxDiscount = Number(coupon.maxDiscount || coupon.maxDiscountValue || 0);

  if (discountType === 'free_delivery') {
    discountAmount = 0;
  } else if (discountType === 'percent' || discountType === 'percentage') {
    discountAmount = Math.round((total * discountValue) / 100);
    if (maxDiscount > 0) discountAmount = Math.min(discountAmount, maxDiscount);
  } else {
    discountAmount = discountValue;
  }

  discountAmount = Math.min(discountAmount, total);

  return res.json({
    success: true,
    message: `Coupon ${coupon.code} applied successfully!`,
    result: {
      code: coupon.code,
      description: coupon.description,
      title:
        discountType === 'percent' || discountType === 'percentage'
          ? `${discountValue}% OFF`
          : discountType === 'free_delivery'
            ? 'Free Delivery'
            : `₹${discountValue} OFF`,
      discountAmount,
      discountType,
      couponType: String(coupon.couponType || '').toLowerCase(),
      discountValue,
      maxDiscount,
      minOrderValue: minOrder,
      isSellerCoupon: Boolean(coupon.isSellerCoupon),
      couponSource: coupon.isSellerCoupon ? 'seller' : 'admin',
    },
  });
};

export const getOffers = async (_req, res) => {
  setNoCache(res);
  const offers = await getQuickOffers();
  return res.json({ success: true, results: offers });
};

export const getCategories = async (req, res) => {
  // Short TTL: GST/commission rates must not stay stale after admin updates.
  setPublicCache(res, 30);

  const { tree, parentId } = req.query;
  const coords = parseRequestCoords(req);
  const zoneScope = await resolveZoneCatalogScope(coords);
  const productQuery = buildZoneProductFilter(publicProductFilter, zoneScope.sellerIds);
  const hasCoords = coords.lat !== null && coords.lng !== null;
  const countQuery = hasCoords
    ? (zoneScope.serviceAvailable ? productQuery : null)
    : publicProductFilter;

  const [categories, rawCounts] = await Promise.all([
    getQuickCategories({ parentId }),
    countQuery
      ? fetchCategoryProductCounts(countQuery)
      : Promise.resolve(new Map()),
  ]);

  const categoryProductCounts = propagateCategoryProductCounts(rawCounts, categories);
  const mapped = categories.map((cat) => mapCategory(cat, categoryProductCounts.get(String(cat._id)) || 0));

  if (tree === 'true' || tree === true) {
    // Optimized tree builder using a map instead of recursive filter
    const catMap = {};
    mapped.forEach(cat => {
      cat.children = [];
      catMap[String(cat._id)] = cat;
    });
    
    const root = [];
    mapped.forEach(cat => {
      if (cat.parentId && catMap[String(cat.parentId)]) {
        catMap[String(cat.parentId)].children.push(cat);
      } else {
        root.push(cat);
      }
    });

    const propagateTreeProductCounts = (nodes) => {
      for (const node of nodes) {
        if (node.children && node.children.length > 0) {
          propagateTreeProductCounts(node.children);
          const childSum = node.children.reduce((acc, c) => acc + (c.productCount || 0), 0);
          node.productCount = Math.max(Number(node.productCount || 0), childSum);
        }
      }
    };
    propagateTreeProductCounts(root);

    return res.json({ success: true, results: root });
  }

  return res.json({ success: true, results: mapped });
};

export const getProducts = async (req, res) => {
  setPrivateCache(res, 30);

  const { categoryId, search, limit, page, sellerId } = req.query;
  const coords = parseRequestCoords(req);
  const zoneScope = await resolveZoneCatalogScope(coords);
  const zoneMeta = toZoneServiceMeta(zoneScope);
  const query = buildZoneProductFilter(publicProductFilter, zoneScope.sellerIds);

  if (!zoneScope.serviceAvailable) {
    const hasPagination = !!req.query.page;
    return res.json({
      success: true,
      result: {
        items: [],
        ...(hasPagination
          ? {
              total: 0,
              page: Math.max(1, parseInt(page, 10) || 1),
              limit: Math.max(1, Math.min(parseInt(limit, 10) || 20, 100)),
              totalPages: 0,
              hasMore: false,
            }
          : {}),
        ...zoneMeta,
      },
    });
  }

  if (categoryId) {
    query.$or = [
      { categoryId: categoryId },
      { subcategoryId: categoryId },
      { headerId: categoryId }
    ];
  }
  if (search) {
    const term = escapeRegex(String(search).trim().slice(0, 80));
    // Name, brand or tag: the product page's "<brand> · Explore all
    // products" searches by brand, which matched nothing on name alone.
    // In $and so it never replaces the category $or above.
    if (term) {
      const rx = { $regex: term, $options: 'i' };
      query.$and = [
        ...(query.$and || []),
        { $or: [{ name: rx }, { brand: rx }, { tags: rx }] },
      ];
    }
  }
  if (sellerId) {
    query.sellerId = sellerId;
  }

  // Backward compatible pagination
  const hasPagination = !!req.query.page;
  
  let products = [];
  let total = 0;
  let totalPages = 0;
  let hasMore = false;
  let parsedLimit = 50;
  let parsedPage = 1;

  if (hasPagination) {
    parsedPage = Math.max(1, parseInt(page, 10) || 1);
    parsedLimit = Math.max(1, Math.min(parseInt(limit, 10) || 20, 100));
    const skip = (parsedPage - 1) * parsedLimit;
    
    [products, total] = await Promise.all([
      QuickProduct.find(query).sort({ displayRank: -1, createdAt: -1, _id: -1 }).skip(skip).limit(parsedLimit).lean(),
      QuickProduct.countDocuments(query)
    ]);
    totalPages = Math.ceil(total / parsedLimit);
    hasMore = parsedPage < totalPages;
  } else {
    parsedLimit = Number(limit) > 0 ? Math.min(Number(limit), 100) : 50;
    products = await QuickProduct.find(query).sort({ displayRank: -1, createdAt: -1, _id: -1 }).limit(parsedLimit).lean();
  }

  const sellerMap = await buildSellerMap(products);
  const hasAnyInZone = total > 0 || products.length > 0;
  const hasCategoryOrSearch = Boolean(categoryId || search);
  const effectiveMeta =
    !hasAnyInZone && !hasCategoryOrSearch
      ? {
          ...zoneMeta,
          serviceAvailable: false,
          serviceStatus: 'NO_PRODUCTS',
          message: zoneMeta.message || 'Services not available in your area',
        }
      : zoneMeta;

  const responsePayload = {
    success: true,
    result: {
      items: products.map((product) => mapProduct(product, sellerMap)),
      ...effectiveMeta,
    },
  };

  if (hasPagination) {
    responsePayload.result.total = total;
    responsePayload.result.page = parsedPage;
    responsePayload.result.limit = parsedLimit;
    responsePayload.result.totalPages = totalPages;
    responsePayload.result.hasMore = hasMore;
  }

  return res.json(responsePayload);
};

export const getProductById = async (req, res) => {
  setPrivateCache(res, 30);

  const coords = parseRequestCoords(req);
  const zoneScope = await resolveZoneCatalogScope(coords);
  const zoneMeta = toZoneServiceMeta(zoneScope);

  const product = await QuickProduct.findOne({ _id: req.params.productId, ...publicProductFilter }).lean();

  if (!product) {
    return res.status(404).json({ success: false, message: 'Product not found' });
  }

  const inZone =
    zoneScope.serviceAvailable &&
    zoneScope.sellerIds.some((id) => String(id) === String(product.sellerId || ''));

  if (!inZone) {
    return res.status(404).json({
      success: false,
      message: zoneMeta.message || 'Services not available in your area',
      ...zoneMeta,
    });
  }

  const now = new Date();
  const [sellerMap, header, coupons] = await Promise.all([
    buildSellerMap([product]),
    product.headerId
      ? QuickCategory.findById(product.headerId).select('returnsEnabled returnWindowHours').lean()
      : null,
    product.sellerId
      ? SellerCoupon.find({
          sellerId: product.sellerId,
          status: 'Approved',
          isActive: true,
          firstOrderOnly: { $ne: true },
          discountType: { $in: ['percentage', 'fixed'] },
          validFrom: { $lte: now },
          validTill: { $gte: now },
        }).select('code discountType discountValue maxDiscount minOrderValue usageLimit usedCount').lean()
      : [],
  ]);

  const mapped = mapProduct(product, sellerMap);
  const offer = bestSingleItemOffer(coupons, Number(mapped.price) || 0);

  // The replacement policy is set on the product's header category (it is what order
  // returns already go by); shown on the product page like "72 hours replacement".
  return res.json({
    success: true,
    result: {
      ...mapped,
      returnsEnabled: header ? header.returnsEnabled !== false : null,
      returnWindowHours: header ? Number(header.returnWindowHours || 72) : null,
      // "Buy at ₹81 · Apply code X": the seller coupon that lowers one unit's price the most.
      offer,
    },
    ...zoneMeta,
  });
};

/** The coupon that takes the most off a single unit at [price], as `{ code, buyAt, saving }`, or null. */
export const bestSingleItemOffer = (coupons = [], price = 0) => {
  let best = null;
  for (const c of coupons) {
    if (Number(c.minOrderValue || 0) > price) continue;
    if (c.usageLimit != null && Number(c.usedCount || 0) >= Number(c.usageLimit)) continue;
    let off = c.discountType === 'percentage'
      ? (price * Number(c.discountValue || 0)) / 100
      : Number(c.discountValue || 0);
    if (c.discountType === 'percentage' && Number(c.maxDiscount) > 0) off = Math.min(off, Number(c.maxDiscount));
    off = Math.min(Math.round(off), price);
    if (off > 0 && off < price && (!best || off > best.saving)) {
      best = { code: c.code, buyAt: price - off, saving: off };
    }
  }
  return best;
};

/**
 * "People also bought": products that appeared in the same orders as this one (last 180 days),
 * most frequent first, limited to sellers serving the customer's zone.
 */
export const getAlsoBought = async (req, res) => {
  setPrivateCache(res, 60);
  const { productId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(productId)) {
    return res.json({ success: true, results: [] });
  }
  const zoneScope = await resolveZoneCatalogScope(parseRequestCoords(req));
  if (!zoneScope.serviceAvailable) return res.json({ success: true, results: [] });

  const since = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
  const rows = await QuickOrder.aggregate([
    { $match: { 'items.itemId': String(productId), createdAt: { $gte: since } } },
    { $sort: { createdAt: -1 } },
    { $limit: 500 },
    { $unwind: '$items' },
    { $match: { 'items.itemId': { $ne: String(productId) } } },
    { $group: { _id: '$items.itemId', n: { $sum: 1 } } },
    { $sort: { n: -1 } },
    { $limit: 40 },
  ]);
  const ids = rows.map((r) => r._id).filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (!ids.length) return res.json({ success: true, results: [] });

  const products = await QuickProduct.find({
    ...buildZoneProductFilter(publicProductFilter, zoneScope.sellerIds),
    _id: { $in: ids },
  }).lean();
  const rank = new Map(ids.map((id, i) => [String(id), i]));
  products.sort((a, b) => rank.get(String(a._id)) - rank.get(String(b._id)));
  const sellerMap = await buildSellerMap(products);
  return res.json({ success: true, results: products.slice(0, 12).map((p) => mapProduct(p, sellerMap)) });
};

export const getProductReviews = async (req, res) => {
  setPublicCache(res, 300); // 5 minutes cache
  const { productId } = req.params;

  try {
    const reviews = await QuickReview.find({
      productId,
      status: 'approved',
    }).populate('userId', 'name profileImage').sort({ createdAt: -1 }).lean();

    return res.json({
      success: true,
      results: reviews,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch reviews',
    });
  }
};

/**
 * Rate a product you received. Only for a delivered order that contained it, once per order (the same rule as
 * the order rating screen); the star rating raises the product's and its seller's average.
 */
export const submitProductReview = async (req, res) => {
  const { productId, rating, comment, orderId } = req.body || {};
  const userId = req.user?.userId;

  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required to submit a review' });
  }
  const stars = Number(rating);
  if (!productId || !mongoose.Types.ObjectId.isValid(String(productId)) || !Number.isInteger(stars) || stars < 1 || stars > 5) {
    return res.status(400).json({ success: false, message: 'A product and a rating from 1 to 5 are required' });
  }

  try {
    const { rateOrderItems } = await import('../../../core/ratings/orderRatings.service.js');
    const query = {
      userId,
      orderStatus: 'delivered',
      items: { $elemMatch: { itemId: String(productId), type: 'quick' } },
      'ratings.items.itemId': { $ne: String(productId) },
    };
    if (orderId && mongoose.Types.ObjectId.isValid(String(orderId))) query._id = orderId;
    const order = await QuickOrder.findOne(query).sort({ createdAt: -1 });
    if (!order) {
      return res.status(403).json({
        success: false,
        message: 'You can rate a product only after it has been delivered to you, and only once per order',
      });
    }
    const saved = await rateOrderItems({
      orderKind: 'quick',
      order,
      userId,
      items: [{ itemId: String(productId), rating: stars, comment: String(comment || '') }],
    });
    await order.save();
    return res.status(201).json({ success: true, message: 'Thanks for your rating', result: saved[0] || null });
  } catch (error) {
    if (error?.statusCode === 422) return res.status(422).json({ success: false, message: error.message });
    console.error('Error submitting review:', error);
    return res.status(500).json({ success: false, message: 'Failed to submit review' });
  }
};

/** The original open review endpoint (kept for reference; no longer routed - reviews now need a delivered order). */
export const submitProductReviewLegacy = async (req, res) => {
  const { productId, rating, comment } = req.body;
  const userId = req.user?.userId;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required to submit a review',
    });
  }

  if (!productId || !rating || !comment) {
    return res.status(400).json({
      success: false,
      message: 'Product ID, rating, and comment are required',
    });
  }

  try {
    const [product, user] = await Promise.all([
      QuickProduct.findById(productId),
      FoodUser.findById(userId).select('name profileImage'),
    ]);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found',
      });
    }

    const review = await QuickReview.create({
      productId,
      userId,
      userName: user?.name || 'Customer',
      userAvatar: user?.profileImage || '',
      rating: Number(rating),
      comment: String(comment).trim(),
      status: 'approved', // Auto-approving for now as per simple implementation, or can be 'pending'
    });

    return res.status(201).json({
      success: true,
      message: 'Review submitted successfully',
      result: review,
    });
  } catch (error) {
    console.error('Error submitting review:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to submit review',
    });
  }
};

export const getStoreDetails = async (req, res) => {
  setPublicCache(res, 30); // carries open / closed
  try {
    const { storeId } = req.params;
    if (!storeId || !mongoose.Types.ObjectId.isValid(storeId)) {
      return res.status(400).json({ success: false, message: 'Invalid store ID' });
    }
    const seller = await Seller.findById(storeId).select('_id name shopName location shopInfo.openingHours shopInfo.shopImage isAcceptingOrders').lean();
    if (!seller) {
      return res.status(404).json({ success: false, message: 'Store not found' });
    }
    return res.json({
      success: true,
      result: {
        _id: seller._id,
        id: seller._id,
        name: seller.name || '',
        shopName: seller.shopName || seller.name || 'Store',
        location: seller.location || null,
        shopImage: seller.shopInfo?.shopImage || '',
        openingHours: seller.shopInfo?.openingHours || '',
        isOpen: seller.isAcceptingOrders !== false && isStoreCurrentlyOpen(seller.shopInfo?.openingHours || ''),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch store details' });
  }
};

const haversineKm = (lat1, lng1, lat2, lng2) => {
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2
    + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

// GET /quick-commerce/business-categories  - the cards admin made in Fast Fav & More, with how many live shops
// (in the customer's zone when lat/lng are sent) picked each. Open a card with GET /stores?businessCategoryId=<id>.
export const getBusinessCategories = async (req, res) => {
  setPrivateCache(res, 30);
  try {
    const coords = parseRequestCoords(req);
    const zoneScope = await resolveZoneCatalogScope(coords);
    const zoneMeta = toZoneServiceMeta(zoneScope);
    let sellerIds = null;
    if (zoneScope.serviceAvailable && zoneScope.sellerIds.length > 0) {
      sellerIds = zoneScope.sellerIds;
    } else if (!zoneScope.serviceAvailable && (coords.lat !== null || coords.lng !== null)) {
      return res.json({ success: true, results: [], ...zoneMeta });
    }
    const [categories, counts] = await Promise.all([
      listActiveBusinessCategories(),
      countShopsByBusinessCategory(sellerIds),
    ]);
    let results = categories.map((category) => ({ ...category, shopCount: counts.get(category.id) || 0 }));
    if (String(req.query?.hideEmpty || '') === 'true') results = results.filter((category) => category.shopCount > 0);
    return res.json({ success: true, results, ...zoneMeta });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch business categories' });
  }
};

export const getStores = async (req, res) => {
  setPrivateCache(res, 30);
  try {
    const coords = parseRequestCoords(req);
    const zoneScope = await resolveZoneCatalogScope(coords);
    const zoneMeta = toZoneServiceMeta(zoneScope);

    let query = { approvalStatus: 'approved', isActive: true, accountStatus: 'active', docsHold: { $ne: true } };

    if (zoneScope.serviceAvailable && zoneScope.sellerIds.length > 0) {
      query._id = { $in: zoneScope.sellerIds };
    } else if (!zoneScope.serviceAvailable && (coords.lat !== null || coords.lng !== null)) {
      return res.json({ success: true, results: [], ...zoneMeta });
    }

    // ?businessCategoryId=<card id> -> only the shops that picked that business category (Fast Fav & More card).
    const businessCategoryId = String(req.query?.businessCategoryId || req.query?.businessCategory || '').trim();
    if (businessCategoryId) {
      if (!mongoose.Types.ObjectId.isValid(businessCategoryId)) {
        return res.json({ success: true, results: [], ...zoneMeta });
      }
      query.businessCategoryIds = new mongoose.Types.ObjectId(businessCategoryId);
    }

    const sellers = await Seller.find(query)
      .select('_id name shopName location shopInfo.shopImage shopInfo.openingHours rating totalRatings businessCategoryIds isAcceptingOrders displayRank')
      .lean();
    const businessCategoryMap = await loadBusinessCategoryMap(sellers.flatMap((seller) => seller.businessCategoryIds || []));
    const sellerIds = sellers.map((x) => x._id);
    const now = new Date();

    // What each store sells (for the Categories filter), how much, and how fast; plus its
    // live coupons — the store list shows them like Grab's "Rp10.000 off · Min. spend".
    const [catalog, coupons] = await Promise.all([
      sellerIds.length
        ? QuickProduct.aggregate([
            { $match: { ...publicProductFilter, sellerId: { $in: sellerIds } } },
            {
              $group: {
                _id: '$sellerId',
                count: { $sum: 1 },
                headers: { $addToSet: '$headerId' },
                categories: { $addToSet: '$categoryId' },
                deliveryTimes: { $addToSet: '$deliveryTime' },
              },
            },
          ])
        : [],
      sellerIds.length
        ? SellerCoupon.find({
            sellerId: { $in: sellerIds },
            status: 'Approved',
            isActive: true,
            validFrom: { $lte: now },
            validTill: { $gte: now },
          })
            .select('sellerId code discountType discountValue maxDiscount minOrderValue')
            .sort({ discountValue: -1 })
            .lean()
        : [],
    ]);
    const catalogBySeller = new Map(catalog.map((c) => [String(c._id), c]));
    const couponsBySeller = new Map();
    for (const c of coupons) {
      const k = String(c.sellerId);
      if (!couponsBySeller.has(k)) couponsBySeller.set(k, []);
      couponsBySeller.get(k).push({
        code: c.code,
        discountType: c.discountType,
        discountValue: Number(c.discountValue) || 0,
        maxDiscount: Number(c.maxDiscount) || 0,
        minOrderValue: Number(c.minOrderValue) || 0,
      });
    }
    const minutesOf = (t) => Number(String(t || '').match(/\d+/)?.[0]) || null;

    const results = sellers.map((seller) => {
      const cat = catalogBySeller.get(String(seller._id));
      const coordsOf = seller.location?.coordinates;
      const distanceKm =
        coords.lat !== null && coords.lng !== null && Array.isArray(coordsOf) && coordsOf.length === 2
          ? Math.round(haversineKm(coords.lat, coords.lng, coordsOf[1], coordsOf[0]) * 10) / 10
          : null;
      const times = (cat?.deliveryTimes || []).map(minutesOf).filter(Boolean);
      const openingHours = seller.shopInfo?.openingHours || '';
      return {
        _id: seller._id,
        id: seller._id,
        name: seller.name || '',
        shopName: seller.shopName || seller.name || 'Store',
        location: seller.location || null,
        shopImage: seller.shopInfo?.shopImage || '',
        openingHours,
        isOpen: seller.isAcceptingOrders !== false && isStoreCurrentlyOpen(openingHours),
        rating: seller.rating || 0,
        totalRatings: Number(seller.totalRatings) || 0,
        distanceKm,
        deliveryMinutes: times.length ? Math.min(...times) : null,
        productCount: cat?.count || 0,
        categoryIds: [...(cat?.headers || []), ...(cat?.categories || [])].filter(Boolean).map(String),
        // Business categories the shop picked (Fast Fav & More cards)
        businessCategories: (seller.businessCategoryIds || [])
          .map((id) => businessCategoryMap.get(String(id)))
          .filter((c) => c && c.status === 'active')
          .map((c) => ({ id: c.id, label: c.label, imageUrl: c.imageUrl })),
        offers: (couponsBySeller.get(String(seller._id)) || []).slice(0, 3),
        displayRank: seller.displayRank || 0,
      };
    });
    // Admin positions first, then nearest when the customer's location is known.
    results.sort((a, b) => byRank(a, b) || (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9));

    return res.json({ success: true, results, ...zoneMeta });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Failed to fetch stores' });
  }
};
