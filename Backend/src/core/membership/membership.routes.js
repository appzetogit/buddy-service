import express from 'express';
import * as svc from './membership.service.js';

const wrap = (fn) => async (req, res) => {
  try {
    const data = await fn(req);
    res.json({ success: true, data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Something went wrong' });
  }
};
const uid = (req) => req.user?.userId || req.user?.id || req.user?._id;

/** Customer routes (any logged-in customer: Food, Marketplace, Taxi share one account). */
export const userRouter = express.Router();
userRouter.get('/plans', wrap(async (req) => ({ plans: await svc.listPlansForUser(uid(req)) })));
userRouter.get('/me', wrap((req) => svc.getMyMembership(uid(req))));
userRouter.post('/purchase', wrap((req) => svc.createPurchase(uid(req), req.body?.planId)));
userRouter.post('/verify', wrap((req) => svc.verifyPurchase(uid(req), req.body)));

/** Admin routes. */
export const adminRouter = express.Router();
adminRouter.get('/meta', wrap(async () => {
  const { CHARGE_CATALOG, TIERS } = await import('./membership.catalog.js');
  return { catalog: CHARGE_CATALOG, tiers: TIERS };
}));
adminRouter.get('/zones', wrap(() => svc.listZonesAdmin()));
adminRouter.get('/stats', wrap(() => svc.statsAdmin()));
adminRouter.get('/plans', wrap(async () => ({ plans: await svc.listPlansAdmin() })));
adminRouter.post('/plans', wrap((req) => svc.savePlan(req.body)));
adminRouter.put('/plans/:id', wrap((req) => svc.savePlan(req.body, req.params.id)));
adminRouter.delete('/plans/:id', wrap((req) => svc.deletePlan(req.params.id)));
adminRouter.get('/members', wrap((req) => svc.listMembershipsAdmin(req.query)));
adminRouter.get('/members/:id', wrap((req) => svc.getMembershipAdmin(req.params.id)));
