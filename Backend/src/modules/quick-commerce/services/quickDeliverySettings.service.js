import { QuickDeliverySettings } from '../admin/models/quickDeliverySettings.model.js';
import { sanitizeDeliverySpeedOptions } from '../../food/admin/services/admin.service.js';
import { isPeakHourRuleActiveAt, nowInZone } from '../../food/orders/services/order.helpers.js';
import { getDispatchWaitSettings } from '../../food/orders/services/dispatchWait.service.js';
import { getServiceCod } from '../../common/cod/cod.service.js';
import { normalizeDeliveryPricing } from '../../../utils/deliverySlabPricing.js';

/** Values used until an admin saves the settings page (and as the fallback for missing fields). */
export const QUICK_DELIVERY_SETTINGS_DEFAULTS = Object.freeze({
  codEnabled: false,
  offerTimeoutSec: 60,
  broadcastFromAttempt: 3,
  adminAlertFromAttempt: 6,
  maxDispatchAttempts: 10,
  noRiderCancelMinutes: 8,
  sellerAckResendMinutes: 2,
  sellerAckTimeoutMinutes: 5,
  scheduleEnabled: true,
  scheduleLeadMinutes: 30,
  scheduleMinAheadMinutes: 20,
  scheduleMaxDays: 7,
  splitOrderEnabled: true,
  splitOrderThreshold: 20,
  shareTimeoutMinutes: 5,
  multiOrderEnabled: false,
  multiOrderMaxDistance: 5,
  multiOrderAdditionalCharge: 0,
  maxSellersPerOrder: 2,
  deliverySpeedOptions: [],
  autoSpeedByDistance: false,
});

/** When this order's rider hunt began: the order went live, not checkout (scheduled orders sit for hours). */
export const quickHuntStartedAt = (order) =>
  Math.max(new Date(order.createdAt).getTime(), order.activatedAt ? new Date(order.activatedAt).getTime() : 0);

/** How long it may hunt: the admin's no-rider time, or the longer queue time when the customer chose to wait. */
export async function quickHuntLimitMs(order) {
  const minutes = order?.dispatch?.queuedForDriver
    ? (await getDispatchWaitSettings()).queueMaxMinutes
    : (await getQuickDeliverySettings()).noRiderCancelMinutes;
  return minutes * 60 * 1000;
}

const CACHE_TTL_MS = 15 * 1000;
let cached = null;
let cachedAt = 0;

export const clearQuickDeliverySettingsCache = () => {
  cached = null;
  cachedAt = 0;
};

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

const bool = (value, fallback) => (value === undefined || value === null ? fallback : Boolean(value));

/** Coerce a stored / submitted document into a complete, range-checked settings object. */
const normalize = (raw = {}) => {
  const d = QUICK_DELIVERY_SETTINGS_DEFAULTS;
  return {
    codEnabled: bool(raw.codEnabled, d.codEnabled),
    offerTimeoutSec: Math.round(clamp(raw.offerTimeoutSec, 15, 180, d.offerTimeoutSec)),
    broadcastFromAttempt: Math.round(clamp(raw.broadcastFromAttempt, 1, 10, d.broadcastFromAttempt)),
    adminAlertFromAttempt: Math.round(clamp(raw.adminAlertFromAttempt, 1, 20, d.adminAlertFromAttempt)),
    maxDispatchAttempts: Math.round(clamp(raw.maxDispatchAttempts, 1, 30, d.maxDispatchAttempts)),
    noRiderCancelMinutes: clamp(raw.noRiderCancelMinutes, 1, 120, d.noRiderCancelMinutes),
    sellerAckResendMinutes: clamp(raw.sellerAckResendMinutes, 1, 30, d.sellerAckResendMinutes),
    sellerAckTimeoutMinutes: clamp(raw.sellerAckTimeoutMinutes, 2, 60, d.sellerAckTimeoutMinutes),
    scheduleEnabled: bool(raw.scheduleEnabled, d.scheduleEnabled),
    scheduleLeadMinutes: clamp(raw.scheduleLeadMinutes, 5, 240, d.scheduleLeadMinutes),
    scheduleMinAheadMinutes: clamp(raw.scheduleMinAheadMinutes, 5, 240, d.scheduleMinAheadMinutes),
    scheduleMaxDays: Math.round(clamp(raw.scheduleMaxDays, 1, 30, d.scheduleMaxDays)),
    splitOrderEnabled: bool(raw.splitOrderEnabled, d.splitOrderEnabled),
    splitOrderThreshold: Math.max(1, Math.round(Number(raw.splitOrderThreshold) || d.splitOrderThreshold)),
    shareTimeoutMinutes: clamp(raw.shareTimeoutMinutes, 1, 60, d.shareTimeoutMinutes),
    multiOrderEnabled: bool(raw.multiOrderEnabled, d.multiOrderEnabled),
    multiOrderMaxDistance: clamp(raw.multiOrderMaxDistance, 1, 10, d.multiOrderMaxDistance),
    multiOrderAdditionalCharge: Math.max(0, Number(raw.multiOrderAdditionalCharge) || 0),
    maxSellersPerOrder: Math.round(clamp(raw.maxSellersPerOrder, 2, 3, d.maxSellersPerOrder)),
    deliverySpeedOptions: sanitizeDeliverySpeedOptions(raw.deliverySpeedOptions),
    autoSpeedByDistance: bool(raw.autoSpeedByDistance, d.autoSpeedByDistance),
    deliveryPricing: normalizeDeliveryPricing(raw.deliveryPricing),
    // Peak hour rules have their own CRUD (add/update/delete/toggle below) — preserved here
    // untouched so a scalar-settings save never clobbers them.
    peakHourRules: Array.isArray(raw.peakHourRules) ? raw.peakHourRules : [],
  };
};

/** Current QC delivery settings (cached for a few seconds; the admin save clears the cache). */
export async function getQuickDeliverySettings({ fresh = false } = {}) {
  if (!fresh && cached && Date.now() - cachedAt < CACHE_TTL_MS) return cached;
  let doc = null;
  try {
    doc = await QuickDeliverySettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
  } catch {
    doc = null; // settings must never take checkout down; fall back to defaults
  }
  cached = normalize(doc || {});
  cachedAt = Date.now();
  return cached;
}

export async function upsertQuickDeliverySettings(body = {}) {
  const existing = await QuickDeliverySettings.findOne({ isActive: true }).sort({ createdAt: -1 }).lean();
  const merged = normalize({ ...(existing || {}), ...body });
  const saved = existing
    ? await QuickDeliverySettings.findByIdAndUpdate(existing._id, { $set: merged }, { new: true }).lean()
    : (await QuickDeliverySettings.create({ ...merged, isActive: true })).toObject();
  clearQuickDeliverySettingsCache();
  return normalize(saved);
}

/** Loads (creating if missing) the single active QuickDeliverySettings document as a live Mongoose doc. */
async function getOrCreateSettingsDoc() {
  let doc = await QuickDeliverySettings.findOne({ isActive: true }).sort({ createdAt: -1 });
  if (!doc) {
    doc = await QuickDeliverySettings.create({ isActive: true });
  }
  return doc;
}

export async function getPeakHourRules() {
  const doc = await QuickDeliverySettings.findOne({ isActive: true })
    .sort({ createdAt: -1 })
    .select('peakHourRules')
    .lean();
  const list = Array.isArray(doc?.peakHourRules) ? doc.peakHourRules : [];
  const sorted = [...list].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  return { rules: sorted.map((r, index) => ({ ...r, sl: index + 1 })) };
}

export async function createPeakHourRule(body) {
  const doc = await getOrCreateSettingsDoc();
  const sortOrder = doc.peakHourRules.length;
  doc.peakHourRules.push({
    name: body.name || '',
    dateMode: body.dateMode || 'recurring',
    days: body.days || [],
    startDate: body.startDate ?? null,
    endDate: body.endDate ?? null,
    startTime: body.startTime,
    endTime: body.endTime,
    charge: body.charge,
    status: body.status ?? true,
    sortOrder,
  });
  await doc.save();
  clearQuickDeliverySettingsCache();
  return doc.peakHourRules[doc.peakHourRules.length - 1].toObject();
}

export async function updatePeakHourRule(id, body) {
  const doc = await getOrCreateSettingsDoc();
  const rule = doc.peakHourRules.id(id);
  if (!rule) return null;
  rule.name = body.name || '';
  rule.dateMode = body.dateMode || 'recurring';
  rule.days = body.days || [];
  rule.startDate = body.startDate ?? null;
  rule.endDate = body.endDate ?? null;
  rule.startTime = body.startTime;
  rule.endTime = body.endTime;
  rule.charge = body.charge;
  await doc.save();
  clearQuickDeliverySettingsCache();
  return rule.toObject();
}

export async function deletePeakHourRule(id) {
  const doc = await getOrCreateSettingsDoc();
  const rule = doc.peakHourRules.id(id);
  if (!rule) return null;
  rule.deleteOne();
  await doc.save();
  clearQuickDeliverySettingsCache();
  return { id };
}

export async function togglePeakHourRuleStatus(id, status) {
  const doc = await getOrCreateSettingsDoc();
  const rule = doc.peakHourRules.id(id);
  if (!rule) return null;
  rule.status = Boolean(status);
  await doc.save();
  clearQuickDeliverySettingsCache();
  return rule.toObject();
}

/**
 * The active peak-hour rule right now for Quick Commerce (highest charge wins on overlap), or
 * null when none apply. Shares Food's time-window matcher (isPeakHourRuleActiveAt / nowInZone)
 * so both verticals agree on how a window — including overnight wraparound and festival date
 * ranges — is evaluated.
 */
export async function resolveActiveQuickPeakHourSurcharge() {
  const settings = await getQuickDeliverySettings();
  const rules = Array.isArray(settings.peakHourRules) ? settings.peakHourRules : [];
  const activeRules = rules.filter((r) => r && r.status !== false);
  if (!activeRules.length) return null;

  const active = activeRules.filter((rule) => isPeakHourRuleActiveAt(rule, nowInZone(rule.timezone)));
  if (!active.length) return null;

  const best = active.reduce((max, rule) => {
    const charge = Number(rule.charge) || 0;
    return charge > (Number(max?.charge) || 0) ? rule : max;
  }, active[0]);

  const charge = Number(best.charge) || 0;
  if (charge <= 0) return null;

  return { ruleId: best._id, name: best.name || 'Peak Hour', charge };
}

/** Settings the customer app needs: COD availability, schedule rules, speed options, multi-store rules. */
export async function getPublicQuickDeliveryOptions() {
  const s = await getQuickDeliverySettings();
  const options = s.deliverySpeedOptions.filter((o) => o.isEnabled !== false);
  const defaultOption = options.find((o) => o.isDefault) || options[0] || null;
  // COD is governed by the admin COD settings (per service): on/off + advance percent.
  const cod = await getServiceCod('quickCommerce');
  return {
    codEnabled: cod.enabled,
    cod: { enabled: cod.enabled, advancePercent: cod.advancePercent },
    schedule: {
      enabled: s.scheduleEnabled,
      leadMinutes: s.scheduleLeadMinutes,
      minAheadMinutes: s.scheduleMinAheadMinutes,
      maxDays: s.scheduleMaxDays,
    },
    speedOptions: options,
    autoByDistance: s.autoSpeedByDistance && options.some((o) => o.maxDistanceKm > 0),
    defaultSpeedOptionId: defaultOption?.id || null,
    multiSeller: {
      enabled: s.multiOrderEnabled,
      maxSellers: s.maxSellersPerOrder,
      maxDistanceKm: s.multiOrderMaxDistance,
      additionalCharge: s.multiOrderAdditionalCharge,
    },
  };
}
