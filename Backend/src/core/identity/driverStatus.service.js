import mongoose from 'mongoose';
import { BuddyIdentity } from './buddyIdentity.model.js';
import { FoodDeliveryPartner } from '../../modules/food/delivery/models/deliveryPartner.model.js';
import { Driver } from '../../modules/taxi/driver/models/Driver.js';
import { ValidationError, NotFoundError } from '../auth/errors.js';
import { invalidateDriverActiveCache } from '../auth/auth.middleware.js';

/**
 * Syncs Active/Inactive status across FoodDeliveryPartner, BuddyIdentity, and Taxi Driver.
 * Deactivating sets isActive=false and takes the driver offline; auth middlewares & login reject them immediately.
 */
export async function setDriverActiveStatus(id, isActive) {
  if (!id || !mongoose.Types.ObjectId.isValid(id)) {
    throw new ValidationError('Invalid driver ID');
  }
  if (typeof isActive !== 'boolean') {
    throw new ValidationError('isActive boolean is required');
  }

  let partner = await FoodDeliveryPartner.findById(id).select('_id identityId phone').lean();
  let taxiDriver = await Driver.findById(id).select('_id identityId phone').lean();

  if (!partner && taxiDriver) {
    const orQuery = [];
    if (taxiDriver.identityId) orQuery.push({ identityId: taxiDriver.identityId });
    if (taxiDriver.phone) orQuery.push({ phone: taxiDriver.phone });
    if (orQuery.length) {
      partner = await FoodDeliveryPartner.findOne({ $or: orQuery }).select('_id identityId phone').lean();
    }
  }

  if (!partner && !taxiDriver) {
    throw new NotFoundError('Driver not found');
  }

  const identityId = partner?.identityId || taxiDriver?.identityId || null;
  const phone = partner?.phone || taxiDriver?.phone || null;

  const partnerUpdate = isActive
    ? { $set: { isActive: true } }
    : {
        $set: {
          isActive: false,
          availabilityStatus: 'offline',
          isOnline: false,
          'availability.isOnline': false,
        },
      };

  const identityUpdate = isActive
    ? { $set: { isActive: true } }
    : { $set: { isActive: false, activeService: 'off' } };

  const taxiUpdate = isActive
    ? { $set: { active: true, isActive: true } }
    : { $set: { active: false, isActive: false, isOnline: false, is_online: false } };

  const ops = [];
  if (partner?._id) {
    ops.push(FoodDeliveryPartner.updateOne({ _id: partner._id }, partnerUpdate));
  }
  if (identityId) {
    ops.push(BuddyIdentity.updateOne({ _id: identityId }, identityUpdate));
  } else if (phone) {
    ops.push(BuddyIdentity.updateMany({ phone, roles: 'DRIVER' }, identityUpdate));
  }
  if (taxiDriver?._id) {
    ops.push(Driver.updateOne({ _id: taxiDriver._id }, taxiUpdate));
  } else if (identityId || phone) {
    const drvOr = [];
    if (identityId) drvOr.push({ identityId });
    if (phone) drvOr.push({ phone });
    if (partner?._id) drvOr.push({ _id: partner._id });
    ops.push(Driver.updateMany({ $or: drvOr }, taxiUpdate));
  }

  await Promise.all(ops);

  invalidateDriverActiveCache(partner?._id);
  invalidateDriverActiveCache(taxiDriver?._id);
  invalidateDriverActiveCache(identityId);

  return {
    id: String(partner?._id || taxiDriver?._id),
    isActive,
  };
}
