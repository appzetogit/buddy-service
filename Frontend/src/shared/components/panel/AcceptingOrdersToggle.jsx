import { Switch } from "@food/components/ui/switch";

/** "Accepting orders" switch on the restaurant and seller dashboards. Off = closed for instant orders even inside the opening hours. */
export default function AcceptingOrdersToggle({ checked, busy, onChange, className = "" }) {
  return (
    <label
      className={`inline-flex items-center gap-2 rounded-xl border border-[var(--rt-border,#e5e7eb)] bg-white px-2.5 py-1.5 shadow-sm ${className}`}
    >
      <span className="whitespace-nowrap text-[11px] font-semibold text-gray-700 sm:text-xs">
        {checked ? "Accepting orders" : "Not accepting"}
      </span>
      <Switch
        checked={checked}
        disabled={busy}
        onCheckedChange={onChange}
        aria-label="Accepting orders"
        className="data-[state=checked]:bg-[var(--rt-primary-strong,#16a34a)] data-[state=unchecked]:bg-gray-300 disabled:opacity-60"
      />
    </label>
  );
}
