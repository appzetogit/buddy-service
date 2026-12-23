/**
 * Distance-slab delivery pricing + dynamic delivery ETA (Food and Marketplace share this).
 * Off by default (`enabled: false`): every existing order keeps its old fee/ETA until the admin switches it on.
 *
 * Standard fee by road km:  <= baseKm: baseFee | <= flatFromKm: baseFee + (km-baseKm)*perKm |
 *                           <= flatToKm: flatFee | beyond: flatFee + (km-flatToKm)*extraPerKm
 * Priority = Standard + priorityAddOn, Saver = Standard + saverOffset (a delivery option is tied to a mode via `speedMode`).
 * ETA = prep + travel(km * travelMinutesPerKm) + handover + mode offset, shown as "N-(N+range) mins".
 */
export const SPEED_MODES = ['standard', 'priority', 'saver'];

export const DEFAULT_DELIVERY_PRICING = Object.freeze({
  enabled: false,
  // where the customer's base fee comes from: 'rules' = the existing Distance Rules, 'slabs' = the slab fields below
  baseFeeSource: 'rules',
  baseKm: 3,
  baseFee: 40,
  perKm: 10,
  flatFromKm: 7,
  flatToKm: 9.2,
  flatFee: 100,
  extraPerKm: 10,
  priorityAddOn: 20,
  saverOffset: 0,
  // 'round' = pro-rata (9.78 km -> 106), 'ceil' = every started km (9.78 km -> 110)
  rounding: 'round',
  defaultPrepMinutes: 20,
  handoverMinutes: 3,
  travelMinutesPerKm: 1.8,
  etaRangeMinutes: 10,
  etaOffsetStandard: 0,
  etaOffsetPriority: -5,
  etaOffsetSaver: 10,
});

const num = (v, fallback, min = -Infinity, max = Infinity) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Coerce stored / submitted pricing config into a complete, range-checked object. */
export function normalizeDeliveryPricing(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_DELIVERY_PRICING;
  const baseKm = num(r.baseKm, d.baseKm, 0, 100);
  const flatFromKm = Math.max(baseKm, num(r.flatFromKm, d.flatFromKm, 0, 100));
  const flatToKm = Math.max(flatFromKm, num(r.flatToKm, d.flatToKm, 0, 100));
  return {
    enabled: r.enabled === undefined ? d.enabled : Boolean(r.enabled),
    baseFeeSource: r.baseFeeSource === 'slabs' ? 'slabs' : 'rules',
    baseKm,
    baseFee: num(r.baseFee, d.baseFee, 0, 100000),
    perKm: num(r.perKm, d.perKm, 0, 10000),
    flatFromKm,
    flatToKm,
    flatFee: num(r.flatFee, d.flatFee, 0, 100000),
    extraPerKm: num(r.extraPerKm, d.extraPerKm, 0, 10000),
    priorityAddOn: num(r.priorityAddOn, d.priorityAddOn, -100000, 100000),
    saverOffset: num(r.saverOffset, d.saverOffset, -100000, 100000),
    rounding: r.rounding === 'ceil' ? 'ceil' : 'round',
    defaultPrepMinutes: num(r.defaultPrepMinutes, d.defaultPrepMinutes, 0, 600),
    handoverMinutes: num(r.handoverMinutes, d.handoverMinutes, 0, 120),
    travelMinutesPerKm: num(r.travelMinutesPerKm, d.travelMinutesPerKm, 0, 60),
    etaRangeMinutes: num(r.etaRangeMinutes, d.etaRangeMinutes, 0, 120),
    etaOffsetStandard: num(r.etaOffsetStandard, d.etaOffsetStandard, -120, 120),
    etaOffsetPriority: num(r.etaOffsetPriority, d.etaOffsetPriority, -120, 120),
    etaOffsetSaver: num(r.etaOffsetSaver, d.etaOffsetSaver, -120, 120),
  };
}

// 'ceil' charges every started km (9.78 km = 0.58 km past 9.2 -> 1 full km); 'round' is pro-rata.
const extraKm = (km, cfg) => (cfg.rounding === 'ceil' ? Math.ceil(km - 1e-9) : km);

/** Standard delivery fee (₹) for a road distance. Unknown / zero distance = the base fee. */
export function slabStandardFee(km, rawCfg) {
  const cfg = normalizeDeliveryPricing(rawCfg);
  const d = Math.max(0, Number(km) || 0);
  let fee;
  if (d <= cfg.baseKm) fee = cfg.baseFee;
  else if (d <= cfg.flatFromKm) fee = cfg.baseFee + extraKm(d - cfg.baseKm, cfg) * cfg.perKm;
  else if (d <= cfg.flatToKm) fee = cfg.flatFee;
  else fee = cfg.flatFee + extraKm(d - cfg.flatToKm, cfg) * cfg.extraPerKm;
  return Math.max(0, Math.round(fee));
}

/** Add-on (₹, can be negative) a mode charges on top of the Standard fee. */
export function modeFeeModifier(mode, rawCfg) {
  const cfg = normalizeDeliveryPricing(rawCfg);
  if (mode === 'priority') return cfg.priorityAddOn;
  if (mode === 'saver') return cfg.saverOffset;
  return 0;
}

/** { minMinutes, maxMinutes, exactMinutes, label } for one mode. */
export function computeEta({ prepMinutes, km, mode }, rawCfg) {
  const cfg = normalizeDeliveryPricing(rawCfg);
  const prep = Number(prepMinutes) > 0 ? Number(prepMinutes) : cfg.defaultPrepMinutes;
  const offset = mode === 'priority' ? cfg.etaOffsetPriority : mode === 'saver' ? cfg.etaOffsetSaver : cfg.etaOffsetStandard;
  const exact = prep + Math.max(0, Number(km) || 0) * cfg.travelMinutesPerKm + cfg.handoverMinutes + offset;
  const minMinutes = Math.max(1, Math.floor(exact));
  const maxMinutes = minMinutes + cfg.etaRangeMinutes;
  return { minMinutes, maxMinutes, exactMinutes: Number(exact.toFixed(1)), label: `${minMinutes}-${maxMinutes} mins` };
}

/**
 * Per-option price add-on and ETA for the customer app. Only options tied to a mode (`speedMode`) are
 * touched; others keep their own fee and ETA. Returns [] while the feature is off.
 */
export function buildSpeedQuotes(options, { km, prepMinutes }, rawCfg) {
  const cfg = normalizeDeliveryPricing(rawCfg);
  if (!cfg.enabled) return [];
  return (Array.isArray(options) ? options : [])
    .filter((o) => o && SPEED_MODES.includes(o.speedMode))
    .map((o) => {
      const eta = computeEta({ prepMinutes, km, mode: o.speedMode }, cfg);
      return {
        id: o.id,
        speedMode: o.speedMode,
        feeModifier: modeFeeModifier(o.speedMode, cfg),
        time: eta.label,
        estimatedTime: Math.round(eta.exactMinutes),
        etaMinMinutes: eta.minMinutes,
        etaMaxMinutes: eta.maxMinutes,
      };
    });
}
