import { sendResponse } from '../../../../utils/response.js';
import { uploadImageBuffer } from '../../../../services/localUpload.service.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import { Seller } from '../models/seller.model.js';
import { getSellerOrdersController, issueSellerSession } from './seller.controller.js';
import * as outlets from '../services/outlets.service.js';

const wrap = (fn) => async (req, res, next) => {
  try { return await fn(req, res); } catch (e) { return next(e); }
};
const me = (req) => req.user?.userId;

/** Outlet form: name + hours as text fields, shop picture as a file ("shopImage") or an already uploaded URL. */
async function readBody(req) {
  const b = req.body || {};
  const file = req.file;
  const shopImage = file?.buffer ? await uploadImageBuffer(file.buffer, 'seller/shop-image') : b.shopImage;
  // multipart sends the categories as a JSON list ("[\"id\"]") or a comma list; missing = leave unchanged
  let ids = b.businessCategoryIds;
  if (typeof ids === 'string') { try { ids = JSON.parse(ids); } catch { ids = ids.split(',').map((x) => x.trim()).filter(Boolean); } }
  return { shopName: b.shopName, openingHours: b.openingHours, shopImage, businessCategoryIds: Array.isArray(ids) ? ids : undefined };
}

export const listOutletsController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlets', { outlets: await outlets.listOutlets(me(req)) }));

export const addOutletController = wrap(async (req, res) =>
  sendResponse(res, 201, 'Outlet submitted for approval', await outlets.addOutlet(me(req), await readBody(req))));

export const switchOutletController = wrap(async (req, res) => {
  await outlets.assertSameGroup(me(req), req.params.id);
  const target = await Seller.findById(req.params.id);
  // A pending / rejected outlet has no panel yet; opening it would drop the owner into onboarding.
  if (target?.approvalStatus !== 'approved') throw new ValidationError('This outlet is not approved yet');
  return sendResponse(res, 200, 'Outlet switched', await issueSellerSession(target));
});

export const outletAvailabilityController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlet availability updated', await outlets.setOutletAvailability(me(req), req.params.id, req.body?.isAcceptingOrders)));

export const allOutletsAvailabilityController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlets updated', { results: await outlets.setAllOutletsAvailability(me(req), req.body?.isAcceptingOrders) }));

/** Planned outlets while onboarding. `outlets` = list (or JSON string) of { shopName, openingHours, businessCategoryIds }; pictures come as files `image_0`, `image_1`... (index in the list). */
export const plannedOutletsController = wrap(async (req, res) => {
  let list = req.body?.outlets;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { list = []; } }
  list = Array.isArray(list) ? list : [];
  const files = Array.isArray(req.files) ? req.files : [];
  for (const f of files) {
    const m = /^image_(\d+)$/.exec(f.fieldname || '');
    if (m && f.buffer && list[Number(m[1])] && typeof list[Number(m[1])] === 'object') list[Number(m[1])].shopImage = await uploadImageBuffer(f.buffer, 'seller/shop-image');
  }
  return sendResponse(res, 200, 'Outlets saved', await outlets.savePlannedOutlets(me(req), list));
});

export const removeOutletController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlet removed', await outlets.removeOutlet(me(req), req.params.id)));

export const getOutletForEditController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlet', await outlets.getOutletForEdit(me(req), req.params.id)));

export const resubmitOutletController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlet sent for approval again', await outlets.resubmitOutlet(me(req), req.params.id, await readBody(req))));

export const copyCatalogController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Products copied', await outlets.copyCatalog(me(req), req.body?.fromSellerId, req.body?.toSellerId)));

export const addOutletAdminController = wrap(async (req, res) =>
  sendResponse(res, 201, 'Outlet created', await outlets.addOutlet(req.params.id, await readBody(req), { byAdmin: true })));

/**
 * GET /orders?outlet=all: orders of every outlet in one list. Runs the normal list once per outlet and
 * merges, newest first, each row tagged with its outlet.
 * shortcut: each outlet returns its own page of `limit` rows, so deep paging over several outlets is approximate; fine for the live order list.
 */
export async function listOrdersController(req, res, next) {
  try {
    if (req.query?.outlet !== 'all') return getSellerOrdersController(req, res);
    const ids = await outlets.getOutletIds(me(req));
    if (ids.length < 2) return getSellerOrdersController(req, res);
    const names = new Map((await Seller.find({ _id: { $in: ids } }).select('shopName name').lean()).map((s) => [String(s._id), s.shopName || s.name || 'Store']));
    const parts = await Promise.all(ids.map((id) => new Promise((resolve) => {
      const fakeRes = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ id, body: b, code: this.statusCode }); return this; } };
      getSellerOrdersController({ ...req, user: { ...req.user, userId: id }, query: { ...req.query, outlet: undefined } }, fakeRes);
    })));
    const limit = Math.max(1, Math.min(100, Number(req.query?.limit) || 50));
    const items = [];
    let total = 0;
    for (const p of parts) {
      if (p.code >= 400 || !p.body?.result) continue;
      total += Number(p.body.result.total) || 0;
      for (const it of p.body.result.items || []) items.push({ ...it, outletId: p.id, outletName: names.get(p.id) });
    }
    items.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return res.json({ success: true, result: { items: items.slice(0, limit), page: 1, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } });
  } catch (e) { return next(e); }
}
