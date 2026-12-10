import express from 'express';
import { authMiddleware } from '../../../core/auth/auth.middleware.js';
import { requireRoles } from '../../../core/roles/role.middleware.js';
import { adminAccessGuard } from '../../../core/admin/adminAccess.middleware.js';
import { sendResponse } from '../../../utils/response.js';
import * as policies from './partnerPolicy.service.js';

const wrap = (fn, message = 'OK') => async (req, res, next) => {
  try {
    return sendResponse(res, 200, message, await fn(req));
  } catch (err) {
    return next(err);
  }
};

/** Mounted at /v1/partner-policy/admin */
export const partnerPolicyAdminRouter = express.Router();
partnerPolicyAdminRouter.use(authMiddleware, requireRoles('ADMIN'), adminAccessGuard);
partnerPolicyAdminRouter.get('/:audience', wrap((req) => policies.getAdminPolicy(req.params.audience)));
partnerPolicyAdminRouter.put('/:audience', wrap((req) => policies.savePolicy(req.params.audience, req.body, req.user?.userId), 'Policy saved'));

/** Mounted at /v1/partner-policy: the text partners must accept on the last onboarding step. */
export const partnerPolicyPublicRouter = express.Router();
partnerPolicyPublicRouter.get('/:audience', wrap((req) => policies.getPublicPolicy(req.params.audience)));
