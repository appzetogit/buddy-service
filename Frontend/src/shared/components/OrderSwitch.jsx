/** Filter buttons by the shop's own "accepting orders" switch. `counts` = { on, off }; value = "", "on" or "off". */
export function OrderSwitchFilter({ value, onChange, counts = {}, className = "" }) {
  const on = counts.on || 0;
  const off = counts.off || 0;
  const options = [
    { key: "", label: "Orders: all", count: on + off, cls: "bg-slate-900 text-white border-slate-900" },
    { key: "on", label: "Orders ON", count: on, cls: "bg-green-100 text-green-800 border-green-200" },
    { key: "off", label: "Orders OFF", count: off, cls: "bg-red-100 text-red-700 border-red-200" },
  ];
  return (
    <div role="group" aria-label="Filter by orders on or off" className={`flex flex-wrap gap-2 ${className}`}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${value === o.key ? `${o.cls} ring-2 ring-slate-400/50` : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
        >
          {o.label} ({o.count})
        </button>
      ))}
    </div>
  );
}

export function OrderSwitchTag({ on }) {
  return (
    <span className={`mt-1 inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${on ? "bg-green-100 text-green-800 border-green-200" : "bg-red-100 text-red-700 border-red-200"}`}>
      {on ? "Orders ON" : "Orders OFF"}
    </span>
  );
}
