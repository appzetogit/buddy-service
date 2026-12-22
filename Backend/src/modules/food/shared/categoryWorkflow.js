import mongoose from 'mongoose';
import { FoodItem } from '../admin/models/food.model.js';

export const CATEGORY_APPROVAL_STATUSES = ['pending', 'approved', 'rejected'];
export const CATEGORY_FOOD_TYPE_SCOPES = ['Veg', 'Non-Veg', 'Both'];
export const GLOBAL_CATEGORY_FILTER = [{ restaurantId: { $exists: false } }, { restaurantId: null }];

export const toObjectId = (value) => new mongoose.Types.ObjectId(String(value));

export const normalizeCategoryApprovalStatus = (value, fallback = 'pending') => {
    const normalized = String(value || '').trim();
    return CATEGORY_APPROVAL_STATUSES.includes(normalized) ? normalized : fallback;
};

export const normalizeCategoryFoodTypeScope = (value, fallback = 'Both') => {
    const normalized = String(value || '').trim();
    return CATEGORY_FOOD_TYPE_SCOPES.includes(normalized) ? normalized : fallback;
};

export const normalizeFoodTypeForCategory = (value) => {
    const normalized = String(value || '').trim();
    if (normalized === 'Veg') return 'Veg';
    return 'Non-Veg';
};

export const isCategoryPubliclyVisible = (category = {}) => (
    category?.isActive !== false && category?.adminDeactivated !== true
);

export const isCategoryDisabled = (category = {}) => !isCategoryPubliclyVisible(category);

export const isCategoryApproved = (category = {}) => getCategoryApprovalStatus(category) === 'approved';

export const isCategoryVisibleToEndUser = (category = {}) => (
    isCategoryPubliclyVisible(category) && isCategoryApproved(category)
);

export const isCategoryHiddenFromPublic = (category = {}) => !isCategoryVisibleToEndUser(category);

export const ACTIVE_PUBLIC_CATEGORY_FILTER = {
    isActive: { $ne: false },
    adminDeactivated: { $ne: true }
};

export const HIDDEN_PUBLIC_CATEGORY_FILTER = {
    $or: [
        { isActive: false },
        { adminDeactivated: true },
        { approvalStatus: 'pending' },
        { approvalStatus: 'rejected' },
        { approvalStatus: { $exists: false }, isApproved: false }
    ]
};

export const getHiddenFromPublicCategoryIds = async () => {
    const { FoodCategory } = await import('../admin/models/category.model.js');
    return FoodCategory.distinct('_id', HIDDEN_PUBLIC_CATEGORY_FILTER);
};

/** @deprecated Use getHiddenFromPublicCategoryIds */
export const getInactiveCategoryIds = getHiddenFromPublicCategoryIds;

/** Restaurants that switched categories off for themselves: [{ restaurantId, ids }]. */
export const getRestaurantHiddenCategoryRules = async () => {
    const { FoodRestaurant } = await import('../restaurant/models/restaurant.model.js');
    const rows = await FoodRestaurant.find({ 'hiddenCategoryIds.0': { $exists: true } })
        .select('_id hiddenCategoryIds')
        .lean();
    return rows.map((r) => ({ restaurantId: r._id, ids: r.hiddenCategoryIds }));
};

export const buildFoodVisibleCategoryFilter = async () => {
    const [hiddenCategoryIds, rules] = await Promise.all([
        getHiddenFromPublicCategoryIds(),
        getRestaurantHiddenCategoryRules()
    ]);
    const parts = [];
    if (hiddenCategoryIds.length) {
        parts.push({
            $or: [
                { categoryId: { $nin: hiddenCategoryIds } },
                { categoryId: { $exists: false } },
                { categoryId: null }
            ]
        });
    }
    if (rules.length) {
        parts.push({ $nor: rules.map((r) => ({ restaurantId: r.restaurantId, categoryId: { $in: r.ids } })) });
    }
    if (!parts.length) return null;
    return parts.length === 1 ? parts[0] : { $and: parts };
};

export const filterFoodsByVisibleCategories = async (foods = []) => {
    const list = Array.isArray(foods) ? foods.filter(Boolean) : [];
    if (!list.length) return [];

    const hiddenCategoryIds = new Set(
        (await getHiddenFromPublicCategoryIds()).map((id) => String(id))
    );
    const ownHidden = new Set(
        (await getRestaurantHiddenCategoryRules()).flatMap((r) => r.ids.map((id) => `${r.restaurantId}:${id}`))
    );
    if (!hiddenCategoryIds.size && !ownHidden.size) return list;

    return list.filter((food) => {
        const categoryId = food?.categoryId ? String(food.categoryId) : '';
        if (!categoryId) return true;
        return !hiddenCategoryIds.has(categoryId) && !ownHidden.has(`${food?.restaurantId}:${categoryId}`);
    });
};

export const categoryAllowsFoodType = (scope, foodType) => {
    const normalizedScope = normalizeCategoryFoodTypeScope(scope, 'Both');
    const normalizedFoodType = normalizeFoodTypeForCategory(foodType);
    if (normalizedScope === 'Both') return true;
    return normalizedScope === normalizedFoodType;
};

export const isGlobalCategory = (category = {}) => {
    const restaurantId = category?.restaurantId;
    return !restaurantId;
};

export const getCategoryApprovalStatus = (category = {}) => {
    if (CATEGORY_APPROVAL_STATUSES.includes(String(category?.approvalStatus || '').trim())) {
        return String(category.approvalStatus).trim();
    }
    return category?.isApproved === false ? 'pending' : 'approved';
};

const buildCategoryStatsMap = async (categoryIds = []) => {
    const validIds = Array.from(
        new Set(
            (categoryIds || [])
                .map((value) => {
                    if (!value) return '';
                    const raw = String(value);
                    return mongoose.Types.ObjectId.isValid(raw) ? raw : '';
                })
                .filter(Boolean)
        )
    ).map((value) => new mongoose.Types.ObjectId(value));

    if (!validIds.length) return new Map();

    const stats = await FoodItem.aggregate([
        { $match: { categoryId: { $in: validIds } } },
        {
            $group: {
                _id: '$categoryId',
                totalFoods: { $sum: 1 },
                vegFoods: {
                    $sum: {
                        $cond: [{ $eq: ['$foodType', 'Veg'] }, 1, 0]
                    }
                },
                approvedFoods: {
                    $sum: {
                        $cond: [{ $eq: ['$approvalStatus', 'approved'] }, 1, 0]
                    }
                }
            }
        }
    ]);

    return new Map(stats.map((item) => [String(item._id), item]));
};

export const backfillLegacyCategoryWorkflow = async (categories = []) => {
    const list = Array.isArray(categories) ? categories.filter(Boolean) : [];
    if (!list.length) return new Map();

    const statsById = await buildCategoryStatsMap(list.map((category) => category?._id || category?.id));
    const writes = [];

    for (const category of list) {
        const categoryId = String(category?._id || category?.id || '');
        if (!categoryId) continue;

        const stats = statsById.get(categoryId) || null;
        const next = {};
        const hasRestaurantOwner = Boolean(category?.restaurantId);
        const currentApprovalStatus = String(category?.approvalStatus || '').trim();
        const currentFoodTypeScope = String(category?.foodTypeScope || '').trim();

        if (!category?.createdByRestaurantId && hasRestaurantOwner) {
            next.createdByRestaurantId = category.restaurantId;
        }

        if (!CATEGORY_APPROVAL_STATUSES.includes(currentApprovalStatus)) {
            let approvalStatus = 'approved';
            if (hasRestaurantOwner) {
                if (Number(stats?.totalFoods || 0) > 0) {
                    approvalStatus = 'approved';
                } else if (category?.isApproved === false) {
                    approvalStatus = 'pending';
                }
            } else if (category?.isApproved === false) {
                approvalStatus = 'pending';
            }

            next.approvalStatus = approvalStatus;
            next.isApproved = approvalStatus === 'approved';
            if (approvalStatus === 'approved' && !category?.approvedAt) {
                next.approvedAt = category?.updatedAt || category?.createdAt || new Date();
            }
            if (approvalStatus === 'pending' && !category?.requestedAt) {
                next.requestedAt = category?.updatedAt || category?.createdAt || new Date();
            }
        }

        if (!CATEGORY_FOOD_TYPE_SCOPES.includes(currentFoodTypeScope)) {
            let foodTypeScope = 'Both';
            if (Number(stats?.totalFoods || 0) > 0) {
                foodTypeScope = Number(stats?.vegFoods || 0) === Number(stats?.totalFoods || 0) ? 'Veg' : 'Non-Veg';
            }
            next.foodTypeScope = foodTypeScope;
        }

        if (Object.keys(next).length > 0) {
            writes.push({
                updateOne: {
                    filter: { _id: category._id || category.id },
                    update: { $set: next }
                }
            });
            Object.assign(category, next);
        }
    }

    if (writes.length) {
        const { FoodCategory } = await import('../admin/models/category.model.js');
        await FoodCategory.bulkWrite(writes, { ordered: false });
    }

    return statsById;
};

export const serializeCategoryForResponse = (category = {}, options = {}) => {
    const statsById = options.statsById instanceof Map ? options.statsById : new Map();
    const categoryId = String(category?._id || category?.id || '');
    const stats = statsById.get(categoryId) || null;
    const approvalStatus = getCategoryApprovalStatus(category);
    const restaurantId = category?.restaurantId?._id
        ? String(category.restaurantId._id)
        : (category?.restaurantId ? String(category.restaurantId) : null);
    const createdByRestaurantId = category?.createdByRestaurantId?._id
        ? String(category.createdByRestaurantId._id)
        : (category?.createdByRestaurantId ? String(category.createdByRestaurantId) : null);
    const isGlobal = !restaurantId;
    const isOwnedByRestaurant = options.currentRestaurantId
        ? createdByRestaurantId === String(options.currentRestaurantId) || restaurantId === String(options.currentRestaurantId)
        : false;

    return {
        id: category._id || category.id,
        _id: category._id || category.id,
        name: category.name,
        image: category.image || '',
        type: category.type || '',
        status: category.isActive !== false,
        isActive: category.isActive !== false,
        isApproved: approvalStatus === 'approved',
        approvalStatus,
        foodTypeScope: normalizeCategoryFoodTypeScope(category.foodTypeScope, 'Both'),
        rejectionReason: category.rejectionReason || '',
        restaurantId,
        createdByRestaurantId,
        isGlobal,
        globalizedAt: category.globalizedAt || null,
        requestedAt: category.requestedAt || null,
        approvedAt: category.approvedAt || null,
        rejectedAt: category.rejectedAt || null,
        ownedByRestaurant: isOwnedByRestaurant,
        canEdit: options.currentRestaurantId
            ? Boolean(restaurantId && restaurantId === String(options.currentRestaurantId))
            : true,
        canDelete: options.currentRestaurantId
            ? Boolean(restaurantId && restaurantId === String(options.currentRestaurantId) && Number(stats?.totalFoods || 0) === 0)
            : Number(stats?.totalFoods || 0) === 0,
        adminDeactivated: category.adminDeactivated === true,
        canActivate: category.adminDeactivated !== true,
        restaurant: category?.restaurantId?._id
            ? {
                _id: category.restaurantId._id,
                name: category.restaurantId.restaurantName || '',
                ownerName: category.restaurantId.ownerName || '',
                ownerPhone: category.restaurantId.ownerPhone || ''
            }
            : null,
        createdByRestaurant: category?.createdByRestaurantId?._id
            ? {
                _id: category.createdByRestaurantId._id,
                name: category.createdByRestaurantId.restaurantName || '',
                ownerName: category.createdByRestaurantId.ownerName || '',
                ownerPhone: category.createdByRestaurantId.ownerPhone || ''
            }
            : null,
        zoneId: category.zoneId || null,
        sortOrder: category.sortOrder || 0,
        itemCount: options.includeCounts ? Number(stats?.totalFoods || 0) : undefined,
        approvedFoodCount: options.includeCounts ? Number(stats?.approvedFoods || 0) : undefined,
        productCount: category.productCount !== undefined ? Number(category.productCount || 0) : undefined,
        createdAt: category.createdAt,
        updatedAt: category.updatedAt
    };
};
