export const NO_SLOT = { availableFrom: "", availableTo: "" };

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

/** Daily show-time of a dish, picked in 12-hour form. `value` holds 24h "HH:mm" strings; empty = all day. */
export default function TimeSlotFields({ value, onChange }) {
  const on = Boolean(value.availableFrom || value.availableTo);
  const from = value.availableFrom || "06:00";
  const to = value.availableTo || "10:00";

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3">
      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => onChange(e.target.checked ? { availableFrom: "06:00", availableTo: "10:00" } : NO_SLOT)}
        />
        Show only at a particular time
      </label>
      {on ? (
        <>
          <div className="flex flex-wrap gap-4">
            <TimeSelect label="From" value={from} onChange={(v) => onChange({ availableFrom: v, availableTo: to })} />
            <TimeSelect label="To" value={to} onChange={(v) => onChange({ availableFrom: from, availableTo: v })} />
          </div>
          <p className={`text-xs ${from === to ? "text-red-600" : "text-slate-500"}`}>
            {from === to
              ? "Start and end time cannot be the same."
              : from > to
                ? "This runs past midnight into the next day."
                : "Customers see this item only between these times, every day."}
          </p>
        </>
      ) : (
        <p className="text-xs text-slate-500">Shown all day.</p>
      )}
    </div>
  );
}
