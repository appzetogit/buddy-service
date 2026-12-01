import { sendError, sendResponse } from '../../../../utils/response.js';
import { resolveSellerFromRequest } from './seller.controller.js';
import {
  listActiveBusinessCategories,
  resolveSellerBusinessCategories,
  setSellerBusinessCategories,
} from '../../services/businessCategory.service.js';

/**
 * GET /seller/business-categories
 * `available` = every active card the admin made in Fast Fav & More, `selected` = the ones this seller picked.
 */
export const getSellerBusinessCategoriesController = async (req, res, next) => {
  try {
    const seller = await resolveSellerFromRequest(req);
    const [available, selected] = await Promise.all([
      listActiveBusinessCategories(),
      seller ? resolveSellerBusinessCategories(seller) : [],
    ]);
    return sendResponse(res, 200, 'Business categories', {
      available,
      selected,
      selectedIds: selected.map((item) => item.id),
    });
  } catch (error) {
    return next(error);
  }
};

/** PUT /seller/business-categories  { categoryIds: ["<id>", ...] }  (the whole selection; send [] to clear) */
export const updateSellerBusinessCategoriesController = async (req, res, next) => {
  try {
    const seller = await resolveSellerFromRequest(req);
    if (!seller) return sendError(res, 404, 'Seller not found');
    const ids = req.body?.categoryIds ?? req.body?.ids ?? [];
    if (!Array.isArray(ids)) return sendError(res, 400, 'categoryIds must be a list');
    const selected = await setSellerBusinessCategories(seller._id, ids);
    return sendResponse(res, 200, 'Business categories saved', { selected, selectedIds: selected.map((item) => item.id) });
  } catch (error) {
    if (error?.statusCode === 400) return sendError(res, 400, error.message);
    return next(error);
  }
};
