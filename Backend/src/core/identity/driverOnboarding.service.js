import { findRiderByReferralCode } from '../../modules/food/delivery/services/deliveryReferral.service.js';
import { ValidationError, NotFoundError, ConflictError } from '../auth/errors.js';
import { BuddyIdentity } from './buddyIdentity.model.js';
import { FoodDeliveryPartner } from '../../modules/food/delivery/models/deliveryPartner.model.js';
import { normalizeTaxiCategories, syncTaxiProfileToPartner } from './taxiPartnerSync.js';
import { listDriverCities, matchCity, requireCity, toWorkZone, partnerZoneFields } from './driverCities.service.js';
import { Vehicle } from '../../modules/taxi/admin/models/Vehicle.js';

import {
  initServiceStatusesForOnboarding,
  setServiceStatusOnIdentity,
  summariseCapabilitiesFromIdentity,
  getEffectiveServiceStatus,
  ONBOARDING_SERVICES,
} from './driverOnboardingAdmin.service.js';

const VALID_SERVICES = ONBOARDING_SERVICES;
const FOOD_VEHICLE_TYPES = ['bike', 'scooter'];
const LEGACY_VEHICLE_TYPES = ['bike', 'scooter', 'auto', 'car'];

const needsFoodVehicleStep = (services = []) =>
  services.includes('food');

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RE_AADHAAR = /^\d{12}$/;
const RE_PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const RE_DL = /^[A-Z]{2}[ -]?\d{2}[ -]?[A-Z0-9]{1,15}$/i;
const RE_IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const RE_UPI = /^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/;
const RE_VEHICLE = /^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{1,4}$/;
const RE_HTTP_URL = /^https?:\/\/.+/i;
const RE_PERSON_NAME = /^[A-Za-z][A-Za-z\s.'-]{1,79}$/;

const assertString = (value, label, { min = 0, max = 500, pattern, patternMessage } = {}) => {
  const text = sanitize(value);
  if (!text || text.length < min) {
    throw new ValidationError(`${label} is required${min > 1 ? ` (min ${min} characters)` : ''}`);
  }
  if (text.length > max) {
    throw new ValidationError(`${label} is too long (max ${max})`);
  }
  if (pattern && !pattern.test(text)) {
    throw new ValidationError(patternMessage || `Invalid ${label}`);
  }
  return text;
};

const assertOptionalString = (value, label, { max = 500, pattern, patternMessage } = {}) => {
  const text = sanitize(value);
  if (!text) return '';
  if (text.length > max) {
    throw new ValidationError(`${label} is too long (max ${max})`);
  }
  if (pattern && !pattern.test(text)) {
    throw new ValidationError(patternMessage || `Invalid ${label}`);
  }
  return text;
};

const assertHttpUrl = (value, label) => {
  const text = sanitize(value);
  if (!text || !RE_HTTP_URL.test(text)) {
    throw new ValidationError(`${label} is required`);
  }
  return text;
};

const assertOptionalHttpUrl = (value, label) => {
  const text = sanitize(value);
  if (!text) return '';
  if (!RE_HTTP_URL.test(text)) {
    throw new ValidationError(`Invalid ${label}`);
  }
  return text;
};

const getSelectedServices = (identity) => {
  const services = Array.isArray(identity?.onboardingServices) ? identity.onboardingServices : [];
  return services.filter((svc) => VALID_SERVICES.includes(svc));
};

const getNextStep = (identity, currentStep) => {
  const services = getSelectedServices(identity);
  const hasFoodOrQc = needsFoodVehicleStep(services);
  const hasTaxi = services.includes('taxi');

  switch (String(currentStep || '').toLowerCase()) {
    case 'services':
      if (hasFoodOrQc) return 'vehicle_food';
      if (hasTaxi) return 'vehicle_taxi';
      return 'basics';
    case 'vehicle_food':
      if (hasTaxi) return 'vehicle_taxi';
      return 'basics';
    case 'vehicle_taxi':
      return 'basics';
    case 'basics':
      return 'kyc';
    case 'kyc':
      return 'bank';
    case 'bank':
      return 'selfie';
    case 'selfie':
      return 'done';
  // Legacy flow support
    case 'vehicle':
      return 'selfie';
    case 'capabilities':
    case 'services':
      return 'done';
    default:
      return identity.onboardingStep || 'services';
  }
};

/** Map stored step names to the wizard step the client understands. */
export const normalizeOnboardingStepForClient = (step, identity = null) => {
  const normalized = String(step || 'services').toLowerCase();
  if (normalized === 'capabilities') return 'services';
  if (normalized === 'services') {
    // Legacy: final service picker before submit (profile already filled).
    if (identity?.name && identity?.kyc?.aadhaar?.number) {
      return 'selfie';
    }
    return 'services';
  }
  if (normalized === 'vehicle') {
    if (identity?.vehicle?.number && !identity?.foodVehicle?.number) {
      return 'selfie';
    }
    const services = getSelectedServices(identity);
    const effective = services.length ? services : ['food'];
    if (needsFoodVehicleStep(effective) && !identity?.foodVehicle?.number) return 'vehicle_food';
    return 'basics';
  }
  if (normalized === 'done') return 'done';
  if (
    !getSelectedServices(identity).length &&
    !['services', 'vehicle_food'].includes(normalized)
  ) {
    return 'services';
  }
  return normalized;
};

const sanitize = (val) =>
  typeof val === 'string' ? val.trim() : val === undefined ? undefined : val;

const advanceStep = async (identity, currentStep) => {
  identity.onboardingStep = getNextStep(identity, currentStep);
  await identity.save();
};

const normalizeVehicleType = (value = '') => {
  const v = String(value || '').trim().toLowerCase();
  if (v.includes('bike') || v.includes('scooter')) return 'bike';
  if (v.includes('auto') || v.includes('rickshaw')) return 'auto';
  if (LEGACY_VEHICLE_TYPES.includes(v)) return v;
  return 'bike';
};

const normalizeVehicleNumber = (value = '') => String(value || '').trim().toUpperCase();

const excludeExistingDoc = (existingDoc) =>
  existingDoc?._id ? { _id: { $ne: existingDoc._id } } : {};

const assertUniqueVehicleNumber = async (identity, vehicleNumber) => {
  const normalized = normalizeVehicleNumber(vehicleNumber);
  if (!normalized) return;

  const existingPartner = await FoodDeliveryPartner.findOne({
    $or: [{ identityId: identity._id }, { phone: identity.phone }],
  })
    .select('_id phone')
    .lean();

  const partnerConflict = await FoodDeliveryPartner.findOne({
    vehicleNumber: normalized,
    ...excludeExistingDoc(existingPartner),
  })
    .select('phone name')
    .lean();

  if (partnerConflict) {
    throw new ConflictError(
      `Vehicle number ${normalized} is already registered with another delivery partner`,
    );
  }
};

const assertUniquePhoneForProfiles = async (identity, { food = false } = {}) => {
  const phone = String(identity.phone || '').trim();
  if (!phone) return;

  if (food) {
    const partnerConflict = await FoodDeliveryPartner.findOne({
      phone,
      identityId: { $ne: identity._id },
    })
      .select('_id')
      .lean();
    if (partnerConflict) {
      throw new ConflictError('This phone number is already registered as a delivery partner');
    }
  }
};

const normalizeFoodVehicleType = (value = '') => {
  const v = String(value || '').trim().toLowerCase();
  if (v.includes('scooter')) return 'scooter';
  return 'bike';
};

const normalizeTaxiVehicleType = (value = '') => {
  const v = String(value || '').trim().toLowerCase();
  if (v.includes('auto') || v.includes('rickshaw')) return 'auto';
  if (v.includes('car') || v.includes('cab') || v.includes('sedan') || v.includes('suv')) return 'car';
  if (v.includes('scooter')) return 'scooter';
  if (v.includes('bike')) return 'bike';
  return LEGACY_VEHICLE_TYPES.includes(v) ? v : '';
};

const assertCreatableProfiles = async (identity, services = []) => {
  const normalizedServices = Array.isArray(services) ? services : [];
  const needsPartnerProfile = normalizedServices.some((svc) =>
    ['food', 'quickCommerce', 'taxi'].includes(svc),
  );
  if (needsPartnerProfile) {
    await assertUniquePhoneForProfiles(identity, { food: true });
    const vehicleNumber =
      identity.foodVehicle?.number || identity.taxiVehicle?.number || identity.vehicle?.number;
    await assertUniqueVehicleNumber(identity, vehicleNumber);
  }
};

export const updateServices = async (identity, body) => {
  const services = Array.isArray(body?.services)
    ? body.services.filter((svc) => VALID_SERVICES.includes(svc))
    : [];
  if (services.length === 0) {
    throw new ValidationError('Select at least one service to drive for');
  }
  identity.onboardingServices = services;
  identity.markModified('onboardingServices');
  await advanceStep(identity, 'services');
  return identity;
};

export const updateFoodVehicle = async (identity, body) => {
  const { type, number, make, model, color, photoUrl, rcUrl, insuranceUrl, commercialPermitUrl, pucUrl } = body || {};
  const vehicleType = normalizeFoodVehicleType(type);
  if (!FOOD_VEHICLE_TYPES.includes(vehicleType)) {
    throw new ValidationError('Select a valid food delivery vehicle type');
  }
  const vehicleNumber = assertString(number, 'Vehicle number', {
    max: 15,
    pattern: RE_VEHICLE,
    patternMessage: 'Vehicle number must look like MH12AB1234',
  });
  const vehicleMake = assertString(make, 'Vehicle make', { min: 2, max: 60, pattern: /^[A-Za-z0-9][A-Za-z0-9\s.\-/&'()]{0,59}$/ });
  const vehicleModel = assertString(model, 'Vehicle model', { min: 2, max: 60, pattern: /^[A-Za-z0-9][A-Za-z0-9\s.\-/&'()]{0,59}$/ });

  identity.foodVehicle = {
    type: vehicleType,
    make: vehicleMake,
    model: vehicleModel,
    number: normalizeVehicleNumber(vehicleNumber),
    color: assertOptionalString(color, 'Vehicle color', { max: 30 }) || '',
    photoUrl: assertOptionalHttpUrl(photoUrl, 'Vehicle photo') || '',
    rcUrl: assertOptionalHttpUrl(rcUrl ?? identity.foodVehicle?.rcUrl, 'RC document') || '',
    insuranceUrl: assertOptionalHttpUrl(insuranceUrl ?? identity.foodVehicle?.insuranceUrl, 'Insurance document') || '',
    // Not sent (older app) keeps what is saved; an empty string removes it.
    commercialPermitUrl: assertOptionalHttpUrl(commercialPermitUrl ?? identity.foodVehicle?.commercialPermitUrl, 'Commercial permit') || '',
    pucUrl: assertOptionalHttpUrl(pucUrl ?? identity.foodVehicle?.pucUrl, 'PUC certificate') || '',
  };
  await assertUniqueVehicleNumber(identity, identity.foodVehicle.number);
  identity.markModified('foodVehicle');
  await advanceStep(identity, 'vehicle_food');
  return identity;
};

export const updateTaxiVehicle = async (identity, body) => {
  const { type, vehicleTypeId, number, make, model, color, photoUrl, rcUrl, insuranceUrl, commercialPermitUrl, pucUrl, serviceCategories } = body || {};
  let vehicleType = normalizeTaxiVehicleType(type);
  // Picked from the admin's vehicle list (truck, tempo...): ride matching compares the driver's type
  // with the vehicle's icon type / name, so store that key.
  const pickedVehicle = /^[a-f0-9]{24}$/i.test(String(vehicleTypeId || ''))
    ? await Vehicle.findOne({ _id: vehicleTypeId, active: { $ne: false } }).select('name icon_types').lean()
    : null;
  if (pickedVehicle) {
    vehicleType = String(pickedVehicle.icon_types || pickedVehicle.name || '').trim().toLowerCase().replace(/\s+/g, '_') || vehicleType;
  }
  const categories = normalizeTaxiCategories(serviceCategories);
  if (!vehicleType) {
    throw new ValidationError('Select a valid taxi vehicle type');
  }
  const vehicleNumber = assertString(number, 'Vehicle number', {
    max: 15,
    pattern: RE_VEHICLE,
    patternMessage: 'Vehicle number must look like MH12AB1234',
  });
  const vehicleMake = assertString(make, 'Vehicle make', { min: 2, max: 60, pattern: /^[A-Za-z0-9][A-Za-z0-9\s.\-/&'()]{0,59}$/ });
  const vehicleModel = assertString(model, 'Vehicle model', { min: 2, max: 60, pattern: /^[A-Za-z0-9][A-Za-z0-9\s.\-/&'()]{0,59}$/ });

  identity.taxiVehicle = {
    type: vehicleType,
    vehicleTypeId: sanitize(vehicleTypeId) || '',
    make: vehicleMake,
    model: vehicleModel,
    number: normalizeVehicleNumber(vehicleNumber),
    color: assertOptionalString(color, 'Vehicle color', { max: 30 }) || '',
    photoUrl: assertOptionalHttpUrl(photoUrl, 'Vehicle photo') || '',
    rcUrl: assertOptionalHttpUrl(rcUrl ?? identity.taxiVehicle?.rcUrl, 'RC document') || '',
    insuranceUrl: assertOptionalHttpUrl(insuranceUrl ?? identity.taxiVehicle?.insuranceUrl, 'Insurance document') || '',
    commercialPermitUrl: assertOptionalHttpUrl(commercialPermitUrl, 'Commercial permit') || '',
    pucUrl: assertOptionalHttpUrl(pucUrl, 'PUC certificate') || '',
  };
  await assertUniqueVehicleNumber(identity, identity.taxiVehicle.number);
  identity.markModified('taxiVehicle');
  // The kinds of taxi work the driver wants (city / outstation / parcel). Not sent by an older app:
  // leave what is saved (unset = all).
  if (categories) {
    identity.taxiServiceCategories = categories;
    identity.markModified('taxiServiceCategories');
  }
  await advanceStep(identity, 'vehicle_taxi');
  // A partner profile that already exists (resubmission, or added Taxi later) gets it now.
  await syncTaxiProfileToPartner(identity);
  return identity;
};

/**
 * Changes the kinds of taxi work after onboarding (Taxi settings in the driver app). Takes effect on
 * the next ride offer.
 */
/** Active admin vehicle types a taxi/parcel driver can register (bike, auto, car, truck...). */
export const listTaxiVehicleTypes = async () => {
  const vehicles = await Vehicle.find({ active: { $ne: false } })
    .select('name short_description transport_type icon_types capacity image icon')
    .sort({ transport_type: 1, name: 1 })
    .lean();
  const httpUrl = (v) => (/^https?:\/\//i.test(String(v || '')) ? String(v) : '');
  return vehicles.map((v) => ({
    id: String(v._id),
    name: v.name || '',
    description: v.short_description || '',
    transportType: v.transport_type || '',
    iconType: String(v.icon_types || '').toLowerCase(),
    capacity: Number(v.capacity || 0),
    image: httpUrl(v.icon) || httpUrl(v.image),
  }));
};

export const updateTaxiServiceCategories = async (identity, body) => {
  const categories = normalizeTaxiCategories(body?.serviceCategories);
  if (!categories) throw new ValidationError('serviceCategories is required');
  const doc = await BuddyIdentity.findById(identity._id);
  if (!doc) throw new NotFoundError('Identity not found');
  doc.taxiServiceCategories = categories;
  doc.markModified('taxiServiceCategories');
  await doc.save();
  await syncTaxiProfileToPartner(doc);
  return doc;
};

/** The partner behind a typed referral code (short code or partner id); blank = no referrer. */
export const resolveReferrer = async (identity, code) => {
  const raw = sanitize(code);
  if (!raw) return null;
  const referrer = await findRiderByReferralCode(raw, '_id identityId phone');
  if (!referrer) throw new ValidationError('This referral code is not valid');
  if (String(referrer.identityId) === String(identity._id) || referrer.phone === identity.phone) {
    throw new ValidationError('You cannot use your own referral code');
  }
  return referrer._id;
};

/**
 * Sets the zones from the chosen city (`cityId`), or from the typed one (older app). A new driver whose
 * city we do not serve cannot register; one who already registered keeps the zones they have.
 */
const applyCity = async (identity, { cityId, city }) => {
  const text = sanitize(city) || '';
  if (cityId === undefined && !text) return;
  if (cityId === undefined && identity.onboardingComplete && identity.workZone?.cityId) return;
  const cities = await listDriverCities();
  if (!cities.length) return;
  if (cityId === undefined && identity.onboardingComplete && !matchCity(cities, text)) return;
  const services = identity.onboardingComplete ? [] : getSelectedServices(identity);
  const chosen = requireCity(cities, { cityId, text, services });
  identity.workZone = toWorkZone(chosen);
  if (cityId !== undefined) identity.city = chosen.name;
};

export const updateBasics = async (identity, body) => {
  const { name, email, gender, city, state, profileImage, referralCode, cityId } = body || {};
  if (referralCode !== undefined) {
    identity.referredBy = await resolveReferrer(identity, referralCode);
  }
  identity.name = assertString(name, 'Name', { min: 2, max: 80, pattern: RE_PERSON_NAME });
  if (email !== undefined) {
    const normalizedEmail = assertOptionalString(email, 'Email', {
      max: 120,
      pattern: RE_EMAIL,
      patternMessage: 'Enter a valid email address',
    });
    identity.email = normalizedEmail ? normalizedEmail.toLowerCase() : '';
  }
  if (gender !== undefined) {
    const normalizedGender = sanitize(gender);
    if (normalizedGender && !['male', 'female', 'other'].includes(normalizedGender)) {
      throw new ValidationError('Select a valid gender option');
    }
    identity.gender = normalizedGender || '';
  }
  if (city !== undefined) {
    identity.city = assertOptionalString(city, 'City', { max: 60 }) || '';
  }
  if (state !== undefined) {
    identity.state = assertString(state, 'State', { min: 2, max: 60 });
  }
  if (profileImage !== undefined) {
    identity.profileImage = assertOptionalHttpUrl(profileImage, 'Profile image') || '';
  }
  await applyCity(identity, { cityId, city });

  await advanceStep(identity, 'basics');

  // Keep pending partner docs in sync so admin View Details shows city/state.
  const profilePatch = {
    name: identity.name,
    email: identity.email || '',
    city: identity.city || '',
    state: identity.state || '',
    ...partnerZoneFields(identity),
  };
  await FoodDeliveryPartner.updateMany(
    { $or: [{ identityId: identity._id }, { phone: identity.phone }] },
    { $set: profilePatch },
  );

  return identity;
};

export const updateKyc = async (identity, body) => {
  const { aadhaar, pan, drivingLicense } = body || {};
  identity.kyc = identity.kyc || {};
  // Aadhaar number, front photo, and back photo are mandatory; PAN and Driving Licence remain optional.
  const aadhaarNumber = assertString(aadhaar?.number, 'Aadhaar number', {
    max: 12,
    pattern: RE_AADHAAR,
    patternMessage: 'Aadhaar must be a 12-digit number',
  });
  const aadhaarFrontUrl = assertHttpUrl(
    aadhaar?.documentUrl || identity.kyc.aadhaar?.documentUrl,
    'Aadhaar front photo',
  );
  const aadhaarBackUrl = assertHttpUrl(
    aadhaar?.backDocumentUrl || identity.kyc.aadhaar?.backDocumentUrl,
    'Aadhaar back photo',
  );
  identity.kyc.aadhaar = {
    number: aadhaarNumber,
    documentUrl: aadhaarFrontUrl,
    backDocumentUrl: aadhaarBackUrl,
    uploadedAt: new Date(),
  };
  if (pan) {
    const panNumber = assertOptionalString(pan.number, 'PAN number', {
      max: 10,
      pattern: RE_PAN,
      patternMessage: 'PAN must look like ABCDE1234F',
    });
    identity.kyc.pan = {
      number: panNumber,
      documentUrl: assertOptionalHttpUrl(
        pan.documentUrl || (panNumber ? identity.kyc.pan?.documentUrl : ''),
        'PAN photo',
      ),
      uploadedAt: new Date(),
    };
  }
  if (drivingLicense && (drivingLicense.number || drivingLicense.documentUrl)) {
    identity.kyc.drivingLicense = {
      number: assertOptionalString(drivingLicense.number, 'Driving licence number', {
        max: 20,
        pattern: RE_DL,
        patternMessage: 'Enter a valid driving licence number',
      }).toUpperCase(),
      documentUrl: assertOptionalHttpUrl(
        drivingLicense.documentUrl || identity.kyc.drivingLicense?.documentUrl,
        'Driving licence photo',
      ),
      uploadedAt: new Date(),
    };
  }

  identity.markModified('kyc');
  await advanceStep(identity, 'kyc');
  return identity;
};

export const updateBank = async (identity, body) => {
  const { accountHolderName, accountNumber, ifscCode, bankName, branchName, upiId, upiQrCodeUrl } =
    body || {};

  const normalizedUpi = assertOptionalString(upiId, 'UPI ID', {
    max: 256,
    pattern: RE_UPI,
    patternMessage: 'UPI must look like name@bank',
  });
  const normalizedAccount = sanitize(accountNumber)?.replace(/\D/g, '') || '';
  const normalizedIfsc = sanitize(ifscCode) ? String(ifscCode).trim().toUpperCase() : '';

  const hasBank = normalizedAccount && normalizedIfsc;
  const hasUpi = !!normalizedUpi;

  if (!hasBank && !hasUpi) {
    throw new ValidationError(
      'Provide either bank account details (accountNumber + ifscCode) or a UPI ID',
    );
  }

  if (hasBank) {
    if (!/^\d{9,18}$/.test(normalizedAccount)) {
      throw new ValidationError('Account number must be 9–18 digits');
    }
    if (!RE_IFSC.test(normalizedIfsc)) {
      throw new ValidationError('IFSC should look like HDFC0001234');
    }
  }

  identity.bank = {
    accountHolderName: hasBank
      ? assertString(accountHolderName, 'Account holder name', { min: 2, max: 80, pattern: RE_PERSON_NAME })
      : '',
    accountNumber: hasBank ? normalizedAccount : '',
    ifscCode: hasBank ? normalizedIfsc : '',
    bankName: hasBank
      ? assertOptionalString(bankName, 'Bank name', { max: 80 }) || ''
      : '',
    branchName: hasBank
      ? assertOptionalString(branchName, 'Branch name', { max: 80 }) || ''
      : '',
    upiId: hasUpi ? normalizedUpi : '',
    upiQrCodeUrl: hasUpi
      ? assertOptionalHttpUrl(upiQrCodeUrl, 'UPI QR code') || ''
      : '',
    updatedAt: new Date(),
  };

  identity.markModified('bank');
  await advanceStep(identity, 'bank');

  // Keep partner payout fields in sync for admin View Details.
  const bankPatch = {
    bankAccountHolderName: identity.bank.accountHolderName || '',
    bankAccountNumber: identity.bank.accountNumber || '',
    bankIfscCode: identity.bank.ifscCode || '',
    bankName: identity.bank.bankName || '',
    upiId: identity.bank.upiId || '',
    upiQrCode: identity.bank.upiQrCodeUrl || '',
  };
  await FoodDeliveryPartner.updateMany(
    { $or: [{ identityId: identity._id }, { phone: identity.phone }] },
    { $set: bankPatch },
  );

  return identity;
};

export const updateVehicle = async (identity, body) => {
  const { type, make, model, number, color, photoUrl, rcUrl, insuranceUrl } = body || {};
  if (!type || !number) {
    throw new ValidationError('Vehicle type and number are required');
  }
  identity.vehicle = {
    type: normalizeVehicleType(type),
    make: sanitize(make) || '',
    model: sanitize(model) || '',
    number: String(number || '').trim().toUpperCase(),
    color: sanitize(color) || '',
    photoUrl: sanitize(photoUrl) || '',
    rcUrl: sanitize(rcUrl) || '',
    insuranceUrl: sanitize(insuranceUrl) || '',
  };
  await assertUniqueVehicleNumber(identity, identity.vehicle.number);
  identity.markModified('vehicle');
  await advanceStep(identity, 'vehicle');
  return identity;
};

export const updateSelfie = async (identity, body) => {
  const url = assertHttpUrl(body?.selfieUrl, 'Selfie');
  identity.onboardingSelfieUrl = url;
  await advanceStep(identity, 'selfie');
  return identity;
};

/**
 * Marks onboarding complete and creates the requested capability profiles.
 *
 * `FoodDeliveryPartner` docs are created with `status: 'pending'` so admin must
 * approve them before the driver can pick up jobs. KYC + bank + vehicle data is
 * copied from the identity so the driver doesn't re-enter anything.
 */
const hasPayoutDetails = (bank = {}) => {
  const account = String(bank.accountNumber || '').replace(/\D/g, '');
  const ifsc = String(bank.ifscCode || '').trim();
  const upi = String(bank.upiId || '').trim();
  return (account && ifsc) || Boolean(upi);
};

const assertOnboardingDataComplete = (identityDoc, services = []) => {
  if (!identityDoc.name) {
    throw new ValidationError('Complete your profile details before submitting');
  }
  const aadhaarNumber = String(identityDoc.kyc?.aadhaar?.number || '').trim();
  const aadhaarPhoto = String(identityDoc.kyc?.aadhaar?.documentUrl || '').trim();
  const aadhaarBackPhoto = String(identityDoc.kyc?.aadhaar?.backDocumentUrl || '').trim();
  if (!RE_AADHAAR.test(aadhaarNumber)) {
    throw new ValidationError('12-digit Aadhaar number is required before submitting');
  }
  if (!RE_HTTP_URL.test(aadhaarPhoto)) {
    throw new ValidationError('Aadhaar front photo is required before submitting');
  }
  if (!RE_HTTP_URL.test(aadhaarBackPhoto)) {
    throw new ValidationError('Aadhaar back photo is required before submitting');
  }
  if (!hasPayoutDetails(identityDoc.bank)) {
    throw new ValidationError('Add bank account or UPI payout details');
  }
  if (!identityDoc.onboardingSelfieUrl) {
    throw new ValidationError('Selfie is required before submitting');
  }

  if (services.includes('food')) {
    const foodVehicle = identityDoc.foodVehicle || {};
    if (!foodVehicle.number || !foodVehicle.make || !foodVehicle.model) {
      throw new ValidationError('Add your delivery vehicle details');
    }
  }

  if (services.includes('taxi')) {
    const taxiVehicle = identityDoc.taxiVehicle || {};
    if (!taxiVehicle.number || !taxiVehicle.make || !taxiVehicle.model) {
      throw new ValidationError('Add your taxi vehicle details');
    }
  }
};

export const completeOnboarding = async (identity, body) => {
  const identityDoc = await BuddyIdentity.findById(identity._id);
  if (!identityDoc) throw new NotFoundError('Identity not found');

  const services = getSelectedServices(identityDoc).length
    ? getSelectedServices(identityDoc)
    : Array.isArray(body?.services)
      ? body.services.filter((svc) => VALID_SERVICES.includes(svc))
      : [];
  if (services.length === 0) {
    throw new ValidationError('Select at least one service to drive for');
  }

  assertOnboardingDataComplete(identityDoc, services);
  // Again here: the services may have changed since, or the city was saved before cities were checked.
  await applyCity(identityDoc, { cityId: identityDoc.workZone?.cityId || undefined, city: identityDoc.city });

  if (!identityDoc.onboardingServices?.length) {
    identityDoc.onboardingServices = services;
    identityDoc.markModified('onboardingServices');
  }

  await assertCreatableProfiles(identityDoc, services);

  const { partner: existingPartner } = await findPartnerProfiles(identityDoc);

  const serviceRejected = (svc) =>
    getEffectiveServiceStatus(identityDoc, svc, existingPartner).status === 'rejected';

  const isResubmit = services.some(serviceRejected);

  // Food, Quick Commerce and Taxi all ride on the same FoodDeliveryPartner profile
  // (vehicle/KYC/bank record) — create it whenever any of the three is selected, not just food.
  const needsPartner = services.some((svc) => ['food', 'quickCommerce', 'taxi'].includes(svc));
  const createdPartner = needsPartner ? await ensureFoodPartner(identityDoc) : null;
  if (createdPartner) await syncTaxiProfileToPartner(identityDoc);

  if (isResubmit) {
    for (const svc of services) {
      if (!serviceRejected(svc)) continue;
      setServiceStatusOnIdentity(identityDoc, svc, {
        status: 'pending',
        rejectionReason: '',
        rejectedAt: null,
        approvedAt: null,
      });
    }
  } else {
    initServiceStatusesForOnboarding(identityDoc, services);
  }

  identityDoc.onboardingComplete = true;
  identityDoc.onboardingStep = 'done';
  await BuddyIdentity.updateOne(
    { _id: identityDoc._id },
    {
      $set: {
        onboardingComplete: true,
        onboardingStep: 'done',
        serviceStatuses: identityDoc.serviceStatuses,
        workZone: identityDoc.workZone,
        'identityRefs.foodPartnerId': createdPartner?._id || identityDoc.identityRefs?.foodPartnerId || null,
      },
      $addToSet: { roles: 'DRIVER' },
    },
  );

  const capabilities = summariseCapabilitiesFromIdentity(
    identityDoc,
    createdPartner || existingPartner,
  );

  return {
    onboardingComplete: true,
    resubmitted: isResubmit,
    services: services,
    capabilities,
    serviceStatuses: identityDoc.serviceStatuses,
  };
};

const buildFoodPartnerFields = (identity) => ({
  identityId: identity._id,
  name: identity.name,
  phone: identity.phone,
  email: identity.email || '',
  countryCode: identity.countryCode || '+91',
  city: identity.city || '',
  state: identity.state || '',
  ...partnerZoneFields(identity),
  vehicleType: identity.foodVehicle?.type || identity.vehicle?.type || identity.taxiVehicle?.type || '',
  vehicleName:
    [identity.foodVehicle?.make, identity.foodVehicle?.model]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    identity.vehicle?.make ||
    identity.vehicle?.model ||
    [identity.taxiVehicle?.make, identity.taxiVehicle?.model].filter(Boolean).join(' ').trim() ||
    '',
  vehicleNumber: identity.foodVehicle?.number || identity.vehicle?.number || '',
  aadharNumber: identity.kyc?.aadhaar?.number || '',
  aadharPhoto: identity.kyc?.aadhaar?.documentUrl || '',
  panNumber: identity.kyc?.pan?.number || '',
  panPhoto: identity.kyc?.pan?.documentUrl || '',
  drivingLicenseNumber: identity.kyc?.drivingLicense?.number || '',
  drivingLicensePhoto: identity.kyc?.drivingLicense?.documentUrl || '',
  profilePhoto: identity.onboardingSelfieUrl || identity.profileImage || '',
  bankAccountHolderName: identity.bank?.accountHolderName || '',
  bankAccountNumber: identity.bank?.accountNumber || '',
  bankIfscCode: identity.bank?.ifscCode || '',
  bankName: identity.bank?.bankName || '',
  upiId: identity.bank?.upiId || '',
  upiQrCode: identity.bank?.upiQrCodeUrl || '',
});

const findPartnerProfiles = async (identity) => {
  const partner = await FoodDeliveryPartner.findOne({
    $or: [{ identityId: identity._id }, { phone: identity.phone }],
  });
  return { partner };
};

const summarisePartnerCapabilities = (identity, partner) =>
  summariseCapabilitiesFromIdentity(identity, partner);

const ensureFoodPartner = async (identity) => {
  const existing = await FoodDeliveryPartner.findOne({
    $or: [{ identityId: identity._id }, { phone: identity.phone }],
  });
  const fields = buildFoodPartnerFields(identity);
  const foodRejected =
    getEffectiveServiceStatus(identity, 'food', existing).status === 'rejected';

  if (existing) {
    if (!existing.identityId) {
      existing.identityId = identity._id;
    }

    const foodApproved =
      getEffectiveServiceStatus(identity, 'food', existing).status === 'approved';

    if (foodApproved && !foodRejected) {
      return existing;
    }

    if (foodRejected || existing.status === 'rejected') {
      const historyEntry = {
        submittedAt: existing.updatedAt || existing.createdAt || new Date(),
        resubmittedAt: new Date(),
        previousStatus: existing.status,
        previousRejectionReason: existing.rejectionReason || '',
        status: 'pending',
      };
      existing.set({
        ...fields,
        rejectionReason: foodRejected ? '' : existing.rejectionReason,
        rejectedAt: foodRejected ? undefined : existing.rejectedAt,
        approvedAt: foodApproved ? existing.approvedAt : undefined,
        status: foodApproved ? existing.status : 'pending',
      });
      existing.submissionHistory = Array.isArray(existing.submissionHistory)
        ? existing.submissionHistory
        : [];
      existing.submissionHistory.push(historyEntry);
      existing.markModified('submissionHistory');
      await existing.save();
      return existing;
    }

    existing.set(fields);
    await existing.save();
    return existing;
  }

  return FoodDeliveryPartner.create({
    ...fields,
    referredBy: identity.referredBy || null,
    status: 'pending',
    isVerified: false,
    submissionHistory: [{ submittedAt: new Date(), status: 'pending' }],
  });
};

/**
 * Lets an already-onboarded driver (re)enable a capability. No KYC re-entry —
 * the identity already has it.
 */
export const enableCapability = async (identity, service) => {
  if (!identity.onboardingComplete) {
    throw new ValidationError('Complete onboarding before enabling a capability');
  }
  const requested = String(service || '').trim();
  const svc = VALID_SERVICES.find((s) => s.toLowerCase() === requested.toLowerCase());
  if (!svc) {
    throw new ValidationError(`service must be one of: ${VALID_SERVICES.join(', ')}`);
  }
  // Taxi offers are matched on the taxi vehicle; applying without one would be approved blind.
  if (svc === 'taxi' && !identity.taxiVehicle?.number) {
    throw new ValidationError('Add your taxi vehicle details');
  }
  await assertCreatableProfiles(identity, [svc]);
  const partner = await ensureFoodPartner(identity);
  setServiceStatusOnIdentity(identity, svc, {
    status: 'pending',
    rejectionReason: '',
    rejectedAt: null,
    approvedAt: null,
  });
  if (!identity.onboardingServices.includes(svc)) {
    identity.onboardingServices.push(svc);
    identity.markModified('onboardingServices');
  }
  await identity.save();
  return { service: svc, status: svc === 'food' ? partner.status || 'pending' : 'pending' };
};

/**
 * A driver whose onboarding is marked complete but who has no partner profile (it was deleted by an
 * admin, or never created) can never sign in: every later call looks the partner up and fails with
 * "Profile not found", so the app bounces back to the login screen. Open the onboarding again for
 * them instead, so they register (their saved details are kept and pre-filled). Returns whether it
 * had to.
 */
export const reopenOnboardingIfPartnerMissing = async (identity, partner) => {
  if (!identity?.onboardingComplete || partner) return false;
  for (const svc of ONBOARDING_SERVICES) {
    setServiceStatusOnIdentity(identity, svc, {
      status: 'not_enabled',
      rejectionReason: '',
      rejectedAt: null,
      approvedAt: null,
    });
  }
  identity.onboardingComplete = false;
  identity.onboardingStep = 'services';
  await BuddyIdentity.updateOne(
    { _id: identity._id },
    {
      $set: {
        onboardingComplete: false,
        onboardingStep: 'services',
        serviceStatuses: identity.serviceStatuses,
      },
    },
  );
  return true;
};

export const getOnboardingState = async (identity) => {
  if (!identity) throw new NotFoundError('Identity not found');

  const { partner } = await findPartnerProfiles(identity);
  await reopenOnboardingIfPartnerMissing(identity, partner);
  const capabilities = summarisePartnerCapabilities(identity, partner);
  const foodStatus = getEffectiveServiceStatus(identity, 'food', partner);
  const quickCommerceStatus = getEffectiveServiceStatus(identity, 'quickCommerce', partner);
  const taxiStatus = getEffectiveServiceStatus(identity, 'taxi', partner);
  const foodRejected = foodStatus.status === 'rejected';
  const quickCommerceRejected = quickCommerceStatus.status === 'rejected';
  const taxiRejected = taxiStatus.status === 'rejected';
  const resubmitAllowed = foodRejected || quickCommerceRejected || taxiRejected;
  const onboardingLocked = Boolean(identity.onboardingComplete) && !resubmitAllowed;

  return {
    // Identity essentials — useful for the unified driver profile page that
    // renders this state directly (phone/joined date/active service).
    identityId: String(identity._id),
    phone: identity.phone,
    countryCode: identity.countryCode || '+91',
    name: identity.name || '',
    activeService: identity.activeService || 'off',
    isVerified: Boolean(identity.isVerified),
    isActive: identity.isActive !== false,
    lastLoginAt: identity.lastLoginAt || null,
    createdAt: identity.createdAt || null,
    updatedAt: identity.updatedAt || null,

    onboardingComplete: identity.onboardingComplete,
    onboardingLocked,
    resubmitAllowed,
    onboardingStep: normalizeOnboardingStepForClient(identity.onboardingStep, identity),
    onboardingServices: getSelectedServices(identity),
    // The kinds of taxi work chosen (city / outstation / parcel); null = never chosen (takes all).
    taxiServiceCategories: Array.isArray(identity.taxiServiceCategories) && identity.taxiServiceCategories.length
      ? identity.taxiServiceCategories
      : null,
    capabilities,
    serviceStatuses: {
      food: foodStatus,
      quickCommerce: quickCommerceStatus,
      taxi: taxiStatus,
    },
    rejectedServices: [
      foodRejected ? 'food' : null,
      quickCommerceRejected ? 'quickCommerce' : null,
      taxiRejected ? 'taxi' : null,
    ].filter(Boolean),
    rejection: {
      food: foodRejected
        ? {
            reason: foodStatus.rejectionReason || '',
            rejectedAt: foodStatus.rejectedAt || null,
            partnerId: partner?._id ? String(partner._id) : null,
          }
        : null,
      quickCommerce: quickCommerceRejected
        ? {
            reason: quickCommerceStatus.rejectionReason || '',
            rejectedAt: quickCommerceStatus.rejectedAt || null,
            partnerId: partner?._id ? String(partner._id) : null,
          }
        : null,
      taxi: taxiRejected
        ? {
            reason: taxiStatus.rejectionReason || '',
            rejectedAt: taxiStatus.rejectedAt || null,
            partnerId: partner?._id ? String(partner._id) : null,
          }
        : null,
    },
    basics: {
      name: identity.name,
      email: identity.email,
      gender: identity.gender,
      city: identity.city,
      cityId: identity.workZone?.cityId || '',
      state: identity.state,
      profileImage: identity.profileImage,
      referralCode: identity.referredBy ? String(identity.referredBy) : '',
    },
    kyc: identity.kyc || {},
    bank: identity.bank || {},
    vehicle: identity.vehicle || {},
    foodVehicle: identity.foodVehicle || {},
    // The saved taxi vehicle, so the app can resume / pre-fill the taxi vehicle screen.
    taxiVehicle: identity.taxiVehicle || {},
    selfieUrl: identity.onboardingSelfieUrl || '',
  };
};
