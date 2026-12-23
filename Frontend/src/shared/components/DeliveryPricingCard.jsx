import { useState } from "react";
import {
  SPEED_MODES,
  normalizeDeliveryPricing,
  modeFeeModifier,
  computeEta,
} from "@/shared/utils/deliverySlabPricing";

const MODE_LABEL = { standard: "Standard", priority: "Priority", saver: "Saver / Eco" };

const ETA_FIELDS = [
  ["defaultPrepMinutes", "Prep time if not set (min)"],
  ["handoverMinutes", "Pickup handover (min)"],
  ["travelMinutesPerKm", "Travel time per km (min)"],
  ["etaRangeMinutes", "ETA range (max = min + this)"],
  ["etaOffsetStandard", "Standard ETA offset (min)"],
  ["etaOffsetPriority", "Priority ETA offset (min)"],
  ["etaOffsetSaver", "Saver ETA offset (min)"],
];

const inputCls = "w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-green-500 outline-none";

/**
 * Admin card for the Priority/Saver price add-on + distance-based ETA (Food and Marketplace).
 * The base delivery fee always comes from the Distance Rules tab, so it is not set here.
 * `value` is the stored config, `onChange(next)` receives the full config (raw typed values; the server normalizes on save).
 */
export default function DeliveryPricingCard({ value, onChange }) {
  const cfg = { ...normalizeDeliveryPricing(null), ...(value || {}) };
  const [testKm, setTestKm] = useState("9.78");
  // baseFeeSource is pinned to the Distance Rules; a value saved earlier from an old page is corrected on the next save
  const set = (key, v) => onChange({ ...cfg, baseFeeSource: "rules", [key]: v });
  const km = Number(testKm) || 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-green-600" checked={Boolean(cfg.enabled)} onChange={(e) => set("enabled", e.target.checked)} />
        <span>
          <span className="block text-sm font-semibold text-slate-900">Priority / Saver price and live ETA</span>
          <span className="block text-xs text-slate-500">
            The base delivery fee always comes from the Distance Rules tab. When this is on, Priority and Saver add their own amount on top of it and each option shows a delivery time worked out from the distance. Tie each delivery option below to a mode with "Speed mode". Off = nothing changes.
          </span>
        </span>
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Priority add-on (₹)</label>
          <input type="number" step="1" value={cfg.priorityAddOn ?? ""} onChange={(e) => set("priorityAddOn", e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Saver / Eco offset (₹, negative = discount)</label>
          <input type="number" step="1" value={cfg.saverOffset ?? ""} onChange={(e) => set("saverOffset", e.target.value)} className={inputCls} />
        </div>
      </div>

      <div>
        <p className="text-xs font-semibold text-slate-700 mb-2">Delivery time (ETA) = prep + travel + handover + mode offset</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {ETA_FIELDS.map(([key, label]) => (
            <div key={key}>
              <label className="block text-xs font-medium text-slate-500 mb-1">{label}</label>
              <input type="number" step="0.1" value={cfg[key] ?? ""} onChange={(e) => set(key, e.target.value)} className={inputCls} />
            </div>
          ))}
        </div>
        <p className="text-[11px] text-slate-400 mt-1">Prep time comes from each restaurant; Marketplace uses the default above.</p>
      </div>

      <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
        <div className="flex items-center gap-2 mb-2">
          <p className="text-xs font-semibold text-slate-700">Test a distance</p>
          <input type="number" min="0" step="0.1" value={testKm} onChange={(e) => setTestKm(e.target.value)} className="w-24 px-2 py-1 text-sm border border-slate-200 rounded-lg" />
          <span className="text-xs text-slate-500">km</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {SPEED_MODES.map((mode) => {
            const eta = computeEta({ prepMinutes: 0, km, mode }, cfg);
            const add = modeFeeModifier(mode, cfg);
            return (
              <div key={mode} className="rounded-lg bg-white border border-slate-100 p-2 text-center">
                <p className="text-[11px] font-semibold text-slate-500">{MODE_LABEL[mode]}</p>
                <p className="text-sm font-bold text-slate-900">{add === 0 ? "No add-on" : `${add > 0 ? "+" : "-"}₹${Math.abs(add)}`}</p>
                <p className="text-[11px] text-green-700 font-semibold">{eta.label}</p>
              </div>
            );
          })}
        </div>
        <p className="text-[10px] text-slate-400 mt-1">Amounts are added on top of the Distance Rules fee. ETA preview uses the default prep time.</p>
      </div>
    </div>
  );
}

/**
 * The price add-on an option gets from the card (null when the card is off or the option has no mode).
 * Such an option's own ETA / Est. minutes / Fee modifier are not used, so the admin pages hide them.
 */
export function linkedFee(option, rawCfg) {
  const cfg = normalizeDeliveryPricing(rawCfg);
  return cfg.enabled && SPEED_MODES.includes(option?.speedMode) ? modeFeeModifier(option.speedMode, cfg) : null;
}

/** Replaces the option's own ETA / Fee modifier fields when it is tied to a mode. */
export function LinkedNote({ mode, fee }) {
  return (
    <div className="sm:col-span-2 rounded-lg border border-green-100 bg-green-50 px-3 py-2 text-xs text-green-800">
      <strong>{MODE_LABEL[mode]}</strong>: price = Distance Rules fee {fee === 0 ? "(no add-on)" : `${fee > 0 ? "+" : "-"} ₹${Math.abs(fee)}`}, ETA worked out from the distance.
      Both come from the "Priority / Saver price and live ETA" card above, so there is nothing to type here.
    </div>
  );
}

/** Dropdown that ties one delivery option to a pricing mode. */
export function SpeedModeSelect({ value, onChange }) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-500 mb-1">Speed mode (Delivery Pricing)</label>
      <select value={value || ""} onChange={(e) => onChange(e.target.value)} className={inputCls}>
        <option value="">None - use this option's own fee and ETA</option>
        {SPEED_MODES.map((m) => (
          <option key={m} value={m}>{MODE_LABEL[m]}</option>
        ))}
      </select>
    </div>
  );
}
