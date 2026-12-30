import mongoose from 'mongoose';
import { DriverSelfieCheck } from './driverSelfieCheck.model.js';
import { FoodDeliveryPartner } from '../../modules/food/delivery/models/deliveryPartner.model.js';
import { ForbiddenError, ValidationError, NotFoundError } from '../auth/errors.js';
import { uploadFoodImage, deleteFoodImageAsset } from '../../modules/food/services/foodImage.service.js';
import { logger } from '../../utils/logger.js';

export const SELFIE_TRIGGER_EVERY = 3;
export const SELFIE_TTL_MS = 24 * 60 * 60 * 1000;

export const resolvePartnerByDriverOrIdentityId = async (driverOrIdentityId, selectFields = null) => {
  if (!driverOrIdentityId || !mongoose.Types.ObjectId.isValid(String(driverOrIdentityId))) {
    return null;
  }
  const oid = new mongoose.Types.ObjectId(String(driverOrIdentityId));
  let q = FoodDeliveryPartner.findOne({ $or: [{ _id: oid }, { identityId: oid }] });
  if (selectFields) q = q.select(selectFields);
  return q.lean();
};

export const getDriverSelfieCheckStatus = async (driverOrIdentityId) => {
  const partner = await resolvePartnerByDriverOrIdentityId(
    driverOrIdentityId,
    '_id identityId name phone selfieCheck',
  );
  if (!partner) {
    return {
      required: false,
      completedSinceLastSelfie: 0,
      triggerEvery: SELFIE_TRIGGER_EVERY,
      requiredAt: null,
      lastSelfieUrl: '',
      lastSelfieAt: null,
      lastService: '',
    };
  }
  const sc = partner.selfieCheck || {};
  return {
    required: Boolean(sc.required),
    completedSinceLastSelfie: Number(sc.completedSinceLastSelfie || 0),
    triggerEvery: SELFIE_TRIGGER_EVERY,
    requiredAt: sc.requiredAt || null,
    lastSelfieUrl: sc.lastSelfieUrl || '',
    lastSelfieAt: sc.lastSelfieAt || null,
    lastService: sc.lastService || '',
  };
};

/** A driver approved with documents missing takes no work until the admin's Full Approve. */
export const assertDriverNotOnHold = async (driverOrIdentityId) => {
  const id = String(driverOrIdentityId || '');
  if (!/^[a-f0-9]{24}$/i.test(id)) return;
  const held = await FoodDeliveryPartner.exists({ $or: [{ _id: id }, { identityId: id }], docsHold: true });
  if (held) {
    const err = new ForbiddenError(
      'Your account is on hold until admin verifies your documents and gives final approval.',
    );
    err.code = 'DOCUMENTS_PENDING';
    throw err;
  }
};

export const assertDriverSelfieNotRequired = async (driverOrIdentityId) => {
  await assertDriverNotOnHold(driverOrIdentityId);
  const status = await getDriverSelfieCheckStatus(driverOrIdentityId);
  if (status.required) {
    const err = new ForbiddenError(
      `Selfie verification required after ${SELFIE_TRIGGER_EVERY} completed orders. Please capture and upload a live camera selfie to accept new orders.`,
    );
    err.code = 'SELFIE_REQUIRED';
    throw err;
  }
};

const emitSelfieSocketEvent = async (partner, eventName, payload) => {
  try {
    const { getIO } = await import('../../config/socket.js');
    const io = getIO();
    if (!io || !partner?._id) return;
    io.to(`delivery:${String(partner._id)}`).emit(eventName, payload);
    io.to(`user:${String(partner._id)}`).emit(eventName, payload);
    if (partner.identityId) {
      io.to(`user:${String(partner.identityId)}`).emit(eventName, payload);
    }
  } catch {
    // non-fatal
  }
};

/**
 * Call whenever a driver finishes an order/trip (Food, Quick Commerce, or Taxi).
 * Every 3rd completion sets `selfieCheck.required = true`, blocking new orders until
 * the driver uploads a live camera selfie.
 */
export const recordDriverOrderCompletion = async ({
  partnerId = null,
  identityId = null,
  service = 'food',
} = {}) => {
  try {
    const lookupId = partnerId || identityId;
    if (!lookupId || !mongoose.Types.ObjectId.isValid(String(lookupId))) return null;
    const oid = new mongoose.Types.ObjectId(String(lookupId));

    const updated = await FoodDeliveryPartner.findOneAndUpdate(
      { $or: [{ _id: oid }, { identityId: oid }] },
      {
        $inc: { 'selfieCheck.completedSinceLastSelfie': 1 },
        $set: { 'selfieCheck.lastService': String(service || 'food') },
      },
      { new: true },
    ).select('_id identityId name phone selfieCheck').lean();

    if (!updated) return null;

    // Order-target bonuses: a moment later, when the delivered order is surely saved. A miss is caught by the sweep.
    setTimeout(() => {
      import('../../modules/food/delivery/services/earningAddon.service.js')
        .then(({ awardEarningAddons }) => awardEarningAddons(updated._id))
        .catch((err) => logger.warn(`[EarningAddon] ${updated._id}: ${err.message}`));
    }, 3000).unref();

    const count = Number(updated.selfieCheck?.completedSinceLastSelfie || 0);
    if (count >= SELFIE_TRIGGER_EVERY && !updated.selfieCheck?.required) {
      const now = new Date();
      await FoodDeliveryPartner.updateOne(
        { _id: updated._id },
        {
          $set: {
            'selfieCheck.required': true,
            'selfieCheck.requiredAt': now,
          },
        },
      );

      await emitSelfieSocketEvent(updated, 'driver:selfie_required', {
        required: true,
        completedSinceLastSelfie: count,
        triggerEvery: SELFIE_TRIGGER_EVERY,
        service,
        requiredAt: now.toISOString(),
        message: 'You have completed 3 orders. Please upload a live camera selfie to continue receiving orders.',
      });

      try {
        const { notifyOwnerSafely } = await import('../notifications/firebase.service.js');
        await notifyOwnerSafely({
          ownerType: 'DELIVERY_PARTNER',
          ownerId: String(updated._id),
          title: 'Live Selfie Verification Required',
          body: 'You have completed 3 orders. Please click and upload a live camera selfie to receive new orders.',
          data: {
            type: 'driver_selfie_required',
            service: String(service || 'food'),
          },
        });
      } catch {
        // non-fatal
      }

      return { required: true, completedSinceLastSelfie: count };
    }

    return { required: Boolean(updated.selfieCheck?.required), completedSinceLastSelfie: count };
  } catch (err) {
    logger.warn(`[SelfieCheck] recordDriverOrderCompletion failed: ${err.message}`);
    return null;
  }
};

/**
 * Driver uploads a live camera selfie (multipart file OR base64 string).
 * Saves a 24-hour TTL record in `driver_selfie_checks` and resets the 3-order counter.
 */
export const submitDriverSelfieCheck = async ({
  driverOrIdentityId,
  file = null,
  imageBase64 = '',
  service = '',
} = {}) => {
  const partner = await resolvePartnerByDriverOrIdentityId(
    driverOrIdentityId,
    '_id identityId name phone selfieCheck',
  );
  if (!partner) {
    throw new NotFoundError('Delivery partner profile not found');
  }

  let uploadSource = null;
  if (file?.buffer) {
    uploadSource = file;
  } else if (typeof imageBase64 === 'string' && imageBase64.trim()) {
    const raw = imageBase64.trim();
    const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    const mimeType = match ? match[1] : 'image/jpeg';
    const b64 = match ? match[2] : raw;
    const buffer = Buffer.from(b64, 'base64');
    if (!buffer.length) {
      throw new ValidationError('Invalid selfie image data');
    }
    uploadSource = { buffer, mimetype: mimeType };
  }

  if (!uploadSource) {
    throw new ValidationError('Live camera selfie image is required');
  }

  const asset = await uploadFoodImage(uploadSource, 'buddy/driver_selfie_checks');
  const imageUrl = asset?.secure_url || asset?.url || '';
  const publicId = asset?.public_id || asset?.publicId || '';
  if (!imageUrl) {
    throw new ValidationError('Failed to upload selfie image');
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + SELFIE_TTL_MS);
  const resolvedService =
    ['food', 'quickCommerce', 'taxi'].includes(String(service || '').trim())
      ? String(service).trim()
      : (['food', 'quickCommerce', 'taxi'].includes(String(partner.selfieCheck?.lastService || ''))
          ? partner.selfieCheck.lastService
          : 'food');

  const record = await DriverSelfieCheck.create({
    driverId: partner._id,
    identityId: partner.identityId || null,
    driverName: partner.name || 'Driver',
    driverPhone: partner.phone || '',
    service: resolvedService,
    imageUrl,
    publicId,
    completedCountAtUpload: Number(partner.selfieCheck?.completedSinceLastSelfie || SELFIE_TRIGGER_EVERY),
    expiresAt,
  });

  await FoodDeliveryPartner.updateOne(
    { _id: partner._id },
    {
      $set: {
        'selfieCheck.required': false,
        'selfieCheck.completedSinceLastSelfie': 0,
        'selfieCheck.requiredAt': null,
        'selfieCheck.lastSelfieUrl': imageUrl,
        'selfieCheck.lastSelfieAt': now,
      },
    },
  );

  await emitSelfieSocketEvent(partner, 'driver:selfie_verified', {
    required: false,
    completedSinceLastSelfie: 0,
    lastSelfieUrl: imageUrl,
    lastSelfieAt: now.toISOString(),
  });

  return {
    record: record.toObject(),
    status: {
      required: false,
      completedSinceLastSelfie: 0,
      triggerEvery: SELFIE_TRIGGER_EVERY,
      lastSelfieUrl: imageUrl,
      lastSelfieAt: now,
    },
  };
};

export const listAdminSelfieChecks = async ({
  page = 1,
  limit = 20,
  search = '',
  service = '',
} = {}) => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (safePage - 1) * safeLimit;
  const now = new Date();

  const query = { expiresAt: { $gt: now } };
  if (service && ['food', 'quickCommerce', 'taxi'].includes(String(service).trim())) {
    query.service = String(service).trim();
  }
  const term = String(search || '').trim();
  if (term) {
    const rx = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$or = [{ driverName: rx }, { driverPhone: rx }];
  }

  const [items, total] = await Promise.all([
    DriverSelfieCheck.find(query).sort({ createdAt: -1 }).skip(skip).limit(safeLimit).lean(),
    DriverSelfieCheck.countDocuments(query),
  ]);

  // Current details of each driver for the admin card (the selfie record keeps only name and phone).
  const partners = await FoodDeliveryPartner.find({ _id: { $in: items.map((d) => d.driverId) } })
    .select('name phone email city state status availabilityStatus vehicleName vehicleNumber taxiVehicleName taxiVehicleNumber rating totalRatings createdAt')
    .lean();
  const partnerById = new Map(partners.map((p) => [String(p._id), p]));

  return {
    items: items.map((doc) => ({
      ...doc,
      driver: partnerById.get(String(doc.driverId)) || null,
      expiresInSeconds: Math.max(0, Math.round((new Date(doc.expiresAt).getTime() - now.getTime()) / 1000)),
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      pages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
};

export const cleanupExpiredSelfieChecks = async () => {
  const now = new Date();
  const expired = await DriverSelfieCheck.find({ expiresAt: { $lte: now } })
    .select('_id publicId imageUrl')
    .limit(200)
    .lean();

  if (!expired.length) return { deleted: 0 };

  await Promise.allSettled(
    expired.map((doc) => deleteFoodImageAsset({ publicId: doc.publicId, url: doc.imageUrl }).catch(() => null)),
  );
  const res = await DriverSelfieCheck.deleteMany({ _id: { $in: expired.map((d) => d._id) } });
  return { deleted: Number(res.deletedCount || 0) };
};
