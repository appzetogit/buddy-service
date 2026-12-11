import express from 'express';
import { sendResponse } from '../../utils/response.js';
import { authenticateIdentity } from './identity.middleware.js';
import { setDriverMode, getDriverMode } from './driverMode.service.js';
import { upload } from '../../middleware/upload.js';
import {
  getDriverSelfieCheckStatus,
  submitDriverSelfieCheck,
} from './driverSelfieCheck.service.js';

const router = express.Router();

const driverOnly = authenticateIdentity({ roles: ['DRIVER'] });

router.get('/mode', driverOnly, async (req, res, next) => {
  try {
    const state = await getDriverMode(req.identity);
    return sendResponse(res, 200, 'Current driver mode', state);
  } catch (err) {
    next(err);
  }
});

router.post('/mode', driverOnly, async (req, res, next) => {
  try {
    const { mode, latitude, longitude, selfieImageUrl, services } = req.body || {};
    const result = await setDriverMode(req.identity, mode, {
      latitude,
      longitude,
      selfieImageUrl,
      services,
    });
    return sendResponse(res, 200, `Mode set to ${mode}`, result);
  } catch (err) {
    next(err);
  }
});

router.get('/selfie-check/status', driverOnly, async (req, res, next) => {
  try {
    const status = await getDriverSelfieCheckStatus(req.identity?._id);
    return sendResponse(res, 200, 'Selfie verification status', status);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/selfie-check',
  driverOnly,
  upload.fields([
    { name: 'selfie', maxCount: 1 },
    { name: 'image', maxCount: 1 },
    { name: 'photo', maxCount: 1 },
  ]),
  async (req, res, next) => {
    try {
      const file = req.files?.selfie?.[0] || req.files?.image?.[0] || req.files?.photo?.[0] || req.file || null;
      const imageBase64 = req.body?.imageBase64 || req.body?.selfieBase64 || req.body?.image || '';
      const service = req.body?.service || '';
      const result = await submitDriverSelfieCheck({
        driverOrIdentityId: req.identity?._id,
        file,
        imageBase64,
        service,
      });
      return sendResponse(res, 200, 'Live selfie uploaded and verified', result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
