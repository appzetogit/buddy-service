import { sendResponse } from '../../../../utils/response.js';
import { FoodRestaurant } from '../models/restaurant.model.js';
import { issueRestaurantSession } from '../../../../core/auth/auth.service.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import * as outlets from '../services/outlets.service.js';

const wrap = (fn) => async (req, res, next) => {
  try { return await fn(req, res); } catch (e) { return next(e); }
};
const me = (req) => req.user?.userId;

export const listOutletsController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlets', { outlets: await outlets.listOutlets(me(req)) }));

export const addOutletController = wrap(async (req, res) =>
  sendResponse(res, 201, 'Outlet submitted for approval', await outlets.addOutlet(me(req), req.body)));

export const switchOutletController = wrap(async (req, res) => {
  await outlets.assertSameGroup(me(req), req.params.id);
  const target = await FoodRestaurant.findById(req.params.id);
  // A pending / rejected outlet has no panel yet; opening it would drop the owner into onboarding.
  if (target?.status !== 'approved') throw new ValidationError('This outlet is not approved yet');
  return sendResponse(res, 200, 'Outlet switched', await issueRestaurantSession(target));
});

export const outletAvailabilityController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlet availability updated', { restaurant: await outlets.setOutletAvailability(me(req), req.params.id, req.body?.isAcceptingOrders) }));

export const allOutletsAvailabilityController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlets updated', { results: await outlets.setAllOutletsAvailability(me(req), req.body?.isAcceptingOrders) }));

export const plannedOutletsController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlets saved', await outlets.savePlannedOutlets(me(req), req.body?.outlets)));

export const removeOutletController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlet removed', await outlets.removeOutlet(me(req), req.params.id)));

export const getOutletForEditController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlet', await outlets.getOutletForEdit(me(req), req.params.id)));

export const resubmitOutletController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlet sent for approval again', await outlets.resubmitOutlet(me(req), req.params.id, req.body)));

export const copyMenuController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Menu copied', await outlets.copyMenu(me(req), req.body?.fromRestaurantId, req.body?.toRestaurantId)));

export const addOutletAdminController = wrap(async (req, res) =>
  sendResponse(res, 201, 'Outlet created', await outlets.addOutlet(req.params.id, req.body, { byAdmin: true })));

export const groupOutletsAdminController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlets grouped', await outlets.groupOutlets(req.params.id, req.body?.outletIds || [])));

export const ungroupOutletAdminController = wrap(async (req, res) =>
  sendResponse(res, 200, 'Outlet detached', await outlets.ungroupOutlet(req.params.id)));
