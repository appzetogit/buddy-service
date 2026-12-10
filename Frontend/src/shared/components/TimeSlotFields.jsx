export const NO_SLOT = { availableFrom: "", availableTo: "", availableDays: [], availableMonths: [] };

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Chip row; nothing selected = every day / month. */
function Chips({ label, names, first, selected = [], onChange }) {
  const toggle = (n) => onChange(selected.includes(n) ? selected.filter((x) => x !== n) : [...selected, n].sort((a, b) => a - b));
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-slate-600">{label} <span className="font-normal text-slate-500">(none selected = every {label === "Days" ? "day" : "month"})</span></p>
      <div className="flex flex-wrap gap-1.5">
        {names.map((name, i) => {
          const n = i + first;
          const on = selected.includes(n);
          return (
            <button key={name} type="button" onClick={() => toggle(n)} aria-pressed={on}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium ${on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700"}`}>
              {name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const pad = (n) => String(n).padStart(2, "0");

function TimeSelect({ label, value, onChange }) {
  const [hour24, minute] = value.split(":").map(Number);
  const period = hour24 < 12 ? "AM" : "PM";
  const hour = hour24 % 12 || 12;
  const set = (h, m, p) => onChange(`${pad((h % 12) + (p === "PM" ? 12 : 0))}:${pad(m)}`);
  const minutes = [...new Set([...Array.from({ length: 12 }, (_, i) => i * 5), minute])].sort((a, b) => a - b);
  const style = "rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm";

  return (
    <fieldset className="flex items-center gap-2">
      <legend className="mb-1 text-xs font-semibold text-slate-600">{label}</legend>
      <select aria-label={`${label} hour`} value={hour} onChange={(e) => set(Number(e.target.value), minute, period)} className={style}>
        {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
      <span>:</span>
      <select aria-label={`${label} minute`} value={minute} onChange={(e) => set(hour, Number(e.target.value), period)} className={style}>
        {minutes.map((m) => <option key={m} value={m}>{pad(m)}</option>)}
      </select>
      <select aria-label={`${label} AM or PM`} value={period} onChange={(e) => set(hour, minute, e.target.value)} className={style}>
        <option>AM</option>
        <option>PM</option>
      </select>
    </fieldset>
  );
}

/**
 * When a dish can be ordered instantly: daily time window + weekdays + months (all optional).
 * The dish stays visible all day; outside this window customers can only schedule it.
 * `value` holds 24h "HH:mm" strings; empty = no restriction.
 */
export default function TimeSlotFields({ value, onChange }) {
  const days = value.availableDays || [];
  const months = value.availableMonths || [];
  const timeOn = Boolean(value.availableFrom || value.availableTo);
  const from = value.availableFrom || "06:00";
  const to = value.availableTo || "10:00";
  const set = (patch) => onChange({ availableFrom: value.availableFrom || "", availableTo: value.availableTo || "", availableDays: days, availableMonths: months, ...patch });

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3">
      <p className="text-sm font-semibold text-slate-800">Instant order window</p>
      <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-800">
        <input type="checkbox" checked={timeOn} onChange={(e) => set(e.target.checked ? { availableFrom: "06:00", availableTo: "10:00" } : { availableFrom: "", availableTo: "" })} />
        Only at a particular time of day
      </label>
      {timeOn ? (
        <div className="flex flex-wrap gap-4">
          <TimeSelect label="From" value={from} onChange={(v) => set({ availableFrom: v, availableTo: to })} />
          <TimeSelect label="To" value={to} onChange={(v) => set({ availableFrom: from, availableTo: v })} />
        </div>
      ) : null}
      {timeOn ? (
        <p className={`text-xs ${from === to ? "text-red-600" : "text-slate-500"}`}>
          {from === to ? "Start and end time cannot be the same." : from > to ? "This runs past midnight into the next day." : ""}
        </p>
      ) : null}
      <Chips label="Days" names={DAYS} first={0} selected={days} onChange={(v) => set({ availableDays: v })} />
      <Chips label="Months" names={MONTHS} first={1} selected={months} onChange={(v) => set({ availableMonths: v })} />
      <p className="text-xs text-slate-500">
        {timeOn || days.length || months.length
          ? "Customers always see this item, but can order it instantly only inside this window. At other times they can schedule it for a time inside the window."
          : "No restriction: orderable any time."}
      </p>
    </div>
  );
}
