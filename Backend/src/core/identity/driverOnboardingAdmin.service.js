import mongoose from 'mongoose';
import { ValidationError, NotFoundError } from '../auth/errors.js';
import { BuddyIdentity } from './buddyIdentity.model.js';
import { FoodDeliveryPartner } from '../../modules/food/delivery/models/deliveryPartner.model.js';
import { runWithScope, partnerInScope } from '../admin/zoneScope.js';
import { describeZones, listAdminCities, loadZoneNames, partnerZoneFields, requireCity, toWorkZone } from './driverCities.service.js';
import { Driver as LegacyTaxiDriverView } from '../../modules/taxi/driver/models/Driver.js';

export const ONBOARDING_SERVICES = ['food', 'quickCommerce', 'taxi'];

const SERVICE_LABELS = {
  food: 'Food',
  quickCommerce: 'Marketplace',
  taxi: 'Taxi',
};

const normalizeService = (service) => {
  const svc = String(service || '').trim();
  if (!ONBOARDING_SERVICES.includes(svc)) {
    throw new ValidationError(`Invalid service. Must be one of: ${ONBOARDING_SERVICES.join(', ')}`);
  }
  return svc;
};

const normalizeListStatus = (status) => {
  const raw = String(status || 'pending').toLowerCase();
  if (raw === 'denied' || raw === 'rejected') return 'rejected';
  if (raw === 'approved') return 'approved';
  return 'pending';
};

const legacyFoodStatus = (partner) => {
  if (!partner) return 'not_enabled';
  const s = String(partner.status || 'pending').toLowerCase();
  if (s === 'rejected') return 'rejected';
  if (s === 'approved') return 'approved';
  return 'pending';
};

export const getEffectiveServiceStatus = (identity, service, partner = null) => {
  const svc = normalizeService(service);
  const stored = identity?.serviceStatuses?.[svc];
  if (stored?.status && stored.status !== 'not_enabled') {
    return {
      status: stored.status,
      rejectionReason: stored.rejectionReason || '',
      rejectedAt: stored.rejectedAt || null,
      approvedAt: stored.approvedAt || null,
    };
  }

  const selected = Array.isArray(identity?.onboardingServices)
    ? identity.onboardingServices.includes(svc)
    : false;
  if (!selected) {
    return { status: 'not_enabled', rejectionReason: '', rejectedAt: null, approvedAt: null };
  }

  const status = legacyFoodStatus(partner);
  return {
    status,
    rejectionReason: partner?.rejectionReason || '',
    rejectedAt: partner?.rejectedAt || null,
    approvedAt: partner?.approvedAt || null,
  };
};

export const setServiceStatusOnIdentity = (identity, service, patch) => {
  const svc = normalizeService(service);
  identity.serviceStatuses = identity.serviceStatuses || {};
  const current = identity.serviceStatuses[svc] || {};
  identity.serviceStatuses[svc] = {
    status: patch.status ?? current.status ?? 'not_enabled',
    rejectionReason: patch.rejectionReason ?? current.rejectionReason ?? '',
    rejectedAt: patch.rejectedAt !== undefined ? patch.rejectedAt : current.rejectedAt ?? null,
    approvedAt: patch.approvedAt !== undefined ? patch.approvedAt : current.approvedAt ?? null,
    requestedAt: patch.status === 'pending' ? new Date() : current.requestedAt ?? null,
  };
  identity.markModified('serviceStatuses');
};

export const initServiceStatusesForOnboarding = (identity, services = []) => {
  const selected = Array.isArray(services) ? services : [];
  for (const svc of ONBOARDING_SERVICES) {
    if (selected.includes(svc)) {
      const existing = identity.serviceStatuses?.[svc];
      if (existing?.status === 'approved') continue;
      setServiceStatusOnIdentity(identity, svc, {
        status: 'pending',
        rejectionReason: '',
        rejectedAt: null,
        approvedAt: null,
      });
    } else {
      setServiceStatusOnIdentity(identity, svc, {
        status: 'not_enabled',
        rejectionReason: '',
        rejectedAt: null,
        approvedAt: null,
      });
    }
  }
};

export const resolveIdentityFromRequestId = async (id) => {
  if (!id || !mongoose.Types.ObjectId.isValid(id)) return null;

  const identity = await BuddyIdentity.findById(id);
  if (identity) {
    const own = await runWithScope(null, async () => (await findProfilesForIdentity(identity._id)).partner);
    return partnerInScope(own || partnerZoneFields(identity)) ? identity : null;
  }

  const partner = await FoodDeliveryPartner.findById(id).select('identityId phone').lean();
  if (partner?.identityId) {
    return BuddyIdentity.findById(partner.identityId);
  }

  return null;
};

const findProfilesForIdentity = async (identityId) => {
  const partner = await FoodDeliveryPartner.findOne({ identityId }).lean();
  return { partner };
};

const formatServicesLabel = (services = []) =>
  services.map((s) => SERVICE_LABELS[s] || s).join(', ');

/** When the driver asked for this service; requests from before that was saved fall back to their submission. */
export const getRequestedAt = (identity, service, partner) => {
  const last = partner?.submissionHistory?.at(-1);
  return identity?.serviceStatuses?.[service]?.requestedAt
    || last?.resubmittedAt || last?.submittedAt || partner?.createdAt || identity?.createdAt || null;
};

/** 'YYYY-MM-DD' as the start of that day in India. */
const indiaDay = (value, label) => {
  if (!value) return null;
  const day = new Date(`${value}T00:00:00+05:30`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || Number.isNaN(day.getTime())) {
    throw new ValidationError(`${label} must be a date like 2026-12-31`);
  }
  return day.getTime();
};

const buildJoinRequestRow = (identity, service, partner, index = 0, zoneNames = new Map()) => {
  const svcStatus = getEffectiveServiceStatus(identity, service, partner);
  const services = Array.isArray(identity.onboardingServices) ? identity.onboardingServices : [];
  const foodVehicle = identity.foodVehicle || {};
  const taxiVehicle = identity.taxiVehicle || {};
  const legacyVehicle = identity.vehicle || {};

  return {
    _id: partner?._id || identity._id,
    identityId: identity._id,
    partnerId: partner?._id || null,
    sl: index + 1,
    name: identity.name || partner?.name || '',
    email: identity.email || partner?.email || '',
    phone: identity.phone || partner?.phone || '',
    ...describeZones(zoneNames, partner, identity),
    city: identity.city || partner?.city || '',
    requestedAt: getRequestedAt(identity, service, partner),
    jobType: partner?.jobType || '',
    vehicleType: foodVehicle.type || taxiVehicle.type || legacyVehicle.type || partner?.vehicleType || '',
    services,
    servicesLabel: formatServicesLabel(services),
    service,
    serviceStatus: svcStatus.status,
    status: svcStatus.status === 'rejected' ? 'denied' : svcStatus.status,
    rejectionReason: svcStatus.rejectionReason || undefined,
    isResubmission: Boolean(
      (partner?.submissionHistory?.length || 0) > 0 ||
        (identity.serviceStatuses?.[service]?.rejectedAt && svcStatus.status === 'pending'),
    ),
    profilePhoto: identity.onboardingSelfieUrl || partner?.profilePhoto || null,
    profileImage: identity.onboardingSelfieUrl
      ? { url: identity.onboardingSelfieUrl }
      : partner?.profilePhoto
        ? { url: partner.profilePhoto }
        : null,
    serviceStatuses: ONBOARDING_SERVICES.reduce((acc, svc) => {
      acc[svc] = getEffectiveServiceStatus(identity, svc, partner);
      return acc;
    }, {}),
  };
};

/** Newest request on top, numbered from 1. */
export const newestFirst = (rows) => rows
  .sort((a, b) => new Date(b.requestedAt || 0) - new Date(a.requestedAt || 0))
  .map((row, i) => ({ ...row, sl: i + 1 }));

/** Admin: put a driver in a city (its Food, Marketplace and Taxi zones). */
export async function setDriverCity(requestId, cityId) {
  const identity = await resolveIdentityFromRequestId(requestId);
  if (!identity) throw new NotFoundError('Driver not found');
  const city = requireCity(await listAdminCities(), { cityId: String(cityId || '') });
  identity.workZone = toWorkZone(city);
  await identity.save();
  await FoodDeliveryPartner.updateMany({ identityId: identity._id }, { $set: partnerZoneFields(identity) });
  return { cityId: city.id, zone: city.name };
}

export async function getJoinRequests(service, query = {}) {
  const svc = normalizeService(service);
  const listStatus = normalizeListStatus(query.status);

  const filter = {
    onboardingComplete: true,
    onboardingServices: svc,
  };

  const andParts = [];
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const term = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    andParts.push({
      $or: [
        { name: { $regex: term, $options: 'i' } },
        { phone: { $regex: term, $options: 'i' } },
        { email: { $regex: term, $options: 'i' } },
      ],
    });
  }
  if (andParts.length) filter.$and = andParts;

  const wantZone = String(query.zone || '').trim().toLowerCase();
  const from = indiaDay(query.fromDate, 'From date');
  const to = indiaDay(query.toDate, 'To date');

  const skip = Math.max(0, (Number(query.page) || 1) - 1) * Math.max(1, Math.min(1000, Number(query.limit) || 100));
  const limitNum = Math.max(1, Math.min(1000, Number(query.limit) || 100));

  const identities = await BuddyIdentity.find(filter).lean();
  const identityIds = identities.map((i) => i._id);

  // Read past the employee's zone filter, so a driver of another zone is left out instead of looking like
  // one without a profile.
  const [partners, zoneNames] = await Promise.all([
    runWithScope(null, async () => await FoodDeliveryPartner.find({ identityId: { $in: identityIds } }).lean()),
    loadZoneNames(),
  ]);
  const partnerByIdentity = new Map(partners.map((p) => [String(p.identityId), p]));

  const matched = [];
  for (const identity of identities) {
    const partner = partnerByIdentity.get(String(identity._id)) || null;
    if (!partnerInScope(partner || partnerZoneFields(identity))) continue;
    const svcStatus = getEffectiveServiceStatus(identity, svc, partner);
    if (svcStatus.status !== listStatus) continue;

    if (query.vehicleType && String(query.vehicleType).trim()) {
      const vt = String(query.vehicleType).trim().toLowerCase();
      const rowType = (
        identity.foodVehicle?.type ||
        identity.taxiVehicle?.type ||
        identity.vehicle?.type ||
        partner?.vehicleType ||
        ''
      ).toLowerCase();
      if (!rowType.includes(vt)) continue;
    }

    const row = buildJoinRequestRow(identity, svc, partner, 0, zoneNames);
    if (wantZone === 'not_set' ? row.zone : wantZone && !Object.values(row.zones).some((z) => z.toLowerCase() === wantZone)) continue;
    const at = new Date(row.requestedAt || 0).getTime();
    if ((from && at < from) || (to && at >= to + 86400000)) continue;
    matched.push(row);
  }

  const requests = newestFirst(matched);
  return { requests: requests.slice(skip, skip + limitNum) };
}

export async function getJoinRequestDetail(identityId) {
  const identity = await BuddyIdentity.findById(identityId).lean();
  if (!identity) return null;

  const { partner } = await findProfilesForIdentity(identity._id);
  const services = Array.isArray(identity.onboardingServices) ? identity.onboardingServices : [];

  const serviceStatuses = ONBOARDING_SERVICES.reduce((acc, svc) => {
    acc[svc] = getEffectiveServiceStatus(identity, svc, partner);
    return acc;
  }, {});

  return {
    identityId: identity._id,
    partnerId: partner?._id || null,
    name: identity.name || '',
    email: identity.email || '',
    phone: identity.phone || '',
    city: identity.city || '',
    state: identity.state || '',
    gender: identity.gender || '',
    onboardingServices: services,
    servicesLabel: formatServicesLabel(services),
    serviceStatuses,
    onboardingComplete: Boolean(identity.onboardingComplete),
    profilePhoto: identity.onboardingSelfieUrl || partner?.profilePhoto || null,
    profileImage: identity.onboardingSelfieUrl ? { url: identity.onboardingSelfieUrl } : null,
    kyc: identity.kyc || {},
    bank: identity.bank || {},
    foodVehicle: identity.foodVehicle || {},
    selfieUrl: identity.onboardingSelfieUrl || '',
    submissionHistory: Array.isArray(partner?.submissionHistory) ? partner.submissionHistory : [],
    partner: partner || null,
  };
}

const syncFoodPartnerForService = async (identity, service, statusPatch) => {
  const partner = await FoodDeliveryPartner.findOne({ identityId: identity._id });
  if (!partner) return null;

  if (service === 'food') {
    if (statusPatch.status === 'approved') {
      partner.status = 'approved';
      partner.approvedAt = statusPatch.approvedAt || new Date();
      partner.rejectedAt = undefined;
      partner.rejectionReason = '';
    } else if (statusPatch.status === 'rejected') {
      partner.status = 'rejected';
      partner.rejectedAt = statusPatch.rejectedAt || new Date();
      partner.rejectionReason = statusPatch.rejectionReason || '';
      partner.approvedAt = undefined;
    } else if (statusPatch.status === 'pending') {
      partner.status = 'pending';
      partner.rejectionReason = '';
      partner.rejectedAt = undefined;
      partner.approvedAt = undefined;
    }
  }

  await partner.save();
  return partner;
};

/// Taxi has its own approval (the Food one lives in `partner.status`); ride matching reads this flag.
const setTaxiApprovedOnPartner = async (identityId, approved) => {
  await FoodDeliveryPartner.updateMany({ identityId }, { $set: { taxiApproved: Boolean(approved) } });
};

/**
 * The legacy taxi admin "Pending Drivers" screen filters by a loose `approve`/`status` field it
 * writes directly on the shared delivery-partner document (never through BuddyIdentity). That
 * screen's approve action now calls approveDriverAllServices/rejectDriverAllServices like
 * everything else, so this keeps its own filter in sync instead of going stale. Written through
 * the `strict:false` Driver view, since FoodDeliveryPartner's schema doesn't declare this field.
 */
export const syncLegacyTaxiApproveFlag = async (identityId, approved) => {
  try {
    const partner = await FoodDeliveryPartner.findOne({ identityId }).select('_id').lean();
    if (!partner) return;
    await LegacyTaxiDriverView.updateOne(
      { _id: partner._id },
      { $set: { approve: Boolean(approved), status: approved ? 'approved' : 'rejected' } },
    );
  } catch {
    // Best-effort compatibility shim — must never block the real approval.
  }
};

/** True when this driver has never been approved for any service (only then can they be held). */
const isFirstDriverApproval = async (identityId) => {
  const { partner } = await findProfilesForIdentity(identityId);
  return !(partner?.approvedAt || partner?.status === 'approved' || partner?.taxiApproved || partner?.isVerified);
};

const holdDriver = async (identityId) => {
  const { holdIfIncomplete } = await import('../verification/verification.service.js');
  await holdIfIncomplete('driver', identityId);
};

export async function approveDriverService(requestId, service) {
  const svc = normalizeService(service);
  const identity = await resolveIdentityFromRequestId(requestId);
  if (!identity) throw new NotFoundError('Driver onboarding request not found');

  const services = Array.isArray(identity.onboardingServices) ? identity.onboardingServices : [];
  if (!services.includes(svc)) {
    throw new ValidationError(`Driver did not apply for ${SERVICE_LABELS[svc] === 'Food' ? 'delivery' : SERVICE_LABELS[svc]}`);
  }

  const firstApproval = await isFirstDriverApproval(identity._id);
  const approvedAt = new Date();
  setServiceStatusOnIdentity(identity, svc, {
    status: 'approved',
    rejectionReason: '',
    rejectedAt: null,
    approvedAt,
  });
  await identity.save();

  if (svc === 'food') {
    await syncFoodPartnerForService(identity, svc, { status: 'approved', approvedAt });
  }
  if (svc === 'taxi') {
    await syncLegacyTaxiApproveFlag(identity._id, true);
  }
  if (svc === 'taxi') await setTaxiApprovedOnPartner(identity._id, true);
  if (firstApproval) await holdDriver(identity._id);

  const { partner } = await findProfilesForIdentity(identity._id);
  return buildJoinRequestRow(identity.toObject(), svc, partner);
}

export async function rejectDriverService(requestId, service, reason) {
  const svc = normalizeService(service);
  const normalizedReason = typeof reason === 'string' ? reason.trim() : '';
  if (!normalizedReason) {
    throw new ValidationError('Rejection reason is required');
  }

  const identity = await resolveIdentityFromRequestId(requestId);
  if (!identity) throw new NotFoundError('Driver onboarding request not found');

  const services = Array.isArray(identity.onboardingServices) ? identity.onboardingServices : [];
  if (!services.includes(svc)) {
    throw new ValidationError(`Driver did not apply for ${SERVICE_LABELS[svc] === 'Food' ? 'delivery' : SERVICE_LABELS[svc]}`);
  }

  const rejectedAt = new Date();
  setServiceStatusOnIdentity(identity, svc, {
    status: 'rejected',
    rejectionReason: normalizedReason,
    rejectedAt,
    approvedAt: null,
  });
  await identity.save();

  if (svc === 'food') {
    await syncFoodPartnerForService(identity, svc, {
      status: 'rejected',
      rejectionReason: normalizedReason,
      rejectedAt,
    });
  }
  if (svc === 'taxi') {
    await syncLegacyTaxiApproveFlag(identity._id, false);
  }
  if (svc === 'taxi') await setTaxiApprovedOnPartner(identity._id, false);

  const { partner } = await findProfilesForIdentity(identity._id);
  return buildJoinRequestRow(identity.toObject(), svc, partner);
}

/**
 * Approve every service the driver selected at onboarding in one action — the admin's
 * "approve" button doesn't ask which service, it approves the whole application.
 * Already-approved services are left untouched (so re-running this is safe); already-rejected
 * services are re-approved, same as the single-service path.
 */
export async function approveDriverAllServices(requestId) {
  const identity = await resolveIdentityFromRequestId(requestId);
  if (!identity) throw new NotFoundError('Driver onboarding request not found');

  const services = Array.isArray(identity.onboardingServices) ? identity.onboardingServices : [];
  const applicable = services.filter((svc) => ONBOARDING_SERVICES.includes(svc));
  if (!applicable.length) {
    throw new ValidationError('Driver did not select any service to approve');
  }

  const firstApproval = await isFirstDriverApproval(identity._id);
  const approvedAt = new Date();
  for (const svc of applicable) {
    setServiceStatusOnIdentity(identity, svc, {
      status: 'approved',
      rejectionReason: '',
      rejectedAt: null,
      approvedAt,
    });
  }
  await identity.save();

  if (applicable.includes('food')) {
    await syncFoodPartnerForService(identity, 'food', { status: 'approved', approvedAt });
  }
  if (applicable.includes('taxi')) await setTaxiApprovedOnPartner(identity._id, true);
  if (firstApproval) await holdDriver(identity._id);
  await syncLegacyTaxiApproveFlag(identity._id, true);

  const { partner } = await findProfilesForIdentity(identity._id);
  return applicable.map((svc) => buildJoinRequestRow(identity.toObject(), svc, partner));
}

/** Reject every service the driver selected at onboarding, with one shared reason. */
export async function rejectDriverAllServices(requestId, reason) {
  const normalizedReason = typeof reason === 'string' ? reason.trim() : '';
  if (!normalizedReason) {
    throw new ValidationError('Rejection reason is required');
  }

  const identity = await resolveIdentityFromRequestId(requestId);
  if (!identity) throw new NotFoundError('Driver onboarding request not found');

  const services = Array.isArray(identity.onboardingServices) ? identity.onboardingServices : [];
  const applicable = services.filter((svc) => ONBOARDING_SERVICES.includes(svc));
  if (!applicable.length) {
    throw new ValidationError('Driver did not select any service to reject');
  }

  const rejectedAt = new Date();
  for (const svc of applicable) {
    setServiceStatusOnIdentity(identity, svc, {
      status: 'rejected',
      rejectionReason: normalizedReason,
      rejectedAt,
      approvedAt: null,
    });
  }
  await identity.save();

  if (applicable.includes('food')) {
    await syncFoodPartnerForService(identity, 'food', {
      status: 'rejected',
      rejectionReason: normalizedReason,
      rejectedAt,
    });
  }
  if (applicable.includes('taxi')) await setTaxiApprovedOnPartner(identity._id, false);
  await syncLegacyTaxiApproveFlag(identity._id, false);

  const { partner } = await findProfilesForIdentity(identity._id);
  return applicable.map((svc) => buildJoinRequestRow(identity.toObject(), svc, partner));
}

export const summariseCapabilitiesFromIdentity = (identity, partner = null) => ({
  food: getEffectiveServiceStatus(identity, 'food', partner).status,
  quickCommerce: getEffectiveServiceStatus(identity, 'quickCommerce', partner).status,
  taxi: getEffectiveServiceStatus(identity, 'taxi', partner).status,
});
