import { useNavigate } from "react-router-dom";
import { ArrowUpRight, TrendingUp, TrendingDown } from "lucide-react";
import { cn } from "@food/utils/utils";

/**
 * StatCard — KPI/metric card for the admin panel.
 * Seller-panel compact style: pastel surfaces, tight type, small icon chip.
 *
 * Props:
 *  - title, value, helper, icon
 *  - to / canAccess / onClick — navigation + RBAC (unchanged)
 *  - trend, trendDirection
 *  - cardBg, iconBg, iconColor — optional seller-style color tokens
 */
export function LegacyStatCard({
  title,
  value,
  helper,
  icon,
  to,
  canAccess,
  onClick,
  trend,
  trendDirection = "up",
  cardBg,
  iconBg,
  iconColor,
  className,
}) {
  const navigate = useNavigate();

  if (to && canAccess && !canAccess(to)) return null;

  const clickable = Boolean(to || onClick);
  const handleClick = () => {
    if (to) navigate(to);
    else if (onClick) onClick();
  };

  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? handleClick : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleClick();
              }
            }
          : undefined
      }
      className={cn(
        "group relative overflow-hidden rounded-xl sm:rounded-2xl border p-2.5 sm:p-3 shadow-xs hover:shadow-sm transition-all flex flex-col justify-between",
        cardBg || "bg-white border-slate-200/80",
        clickable && "cursor-pointer active:scale-[0.98]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-1.5">
        {icon && (
          <span
            className={cn(
              "rounded-lg p-1.5 sm:p-2 shrink-0 flex items-center justify-center shadow-xs transition-transform duration-200 group-hover:scale-105",
              iconBg || "bg-slate-100",
              iconColor || "text-slate-600"
            )}
          >
            {icon}
          </span>
        )}
        {trend && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 text-[10px] sm:text-[11px] font-medium px-1.5 py-0.5 rounded-md shrink-0",
              trendDirection === "up"
                ? "text-emerald-700 bg-emerald-100/80"
                : "text-rose-700 bg-rose-100/80"
            )}
          >
            {trendDirection === "up" ? (
              <TrendingUp className="h-2.5 w-2.5" />
            ) : (
              <TrendingDown className="h-2.5 w-2.5" />
            )}
            {trend}
          </span>
        )}
        {clickable && !trend && (
          <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 opacity-0 transition-opacity group-hover:opacity-100" />
        )}
      </div>

      <div className="mt-1.5 min-w-0">
        <p className="text-[11px] sm:text-xs font-medium text-slate-600 truncate tracking-tight">
          {title}
        </p>
        <p className="text-base sm:text-lg font-semibold tracking-tight text-[#1c1c1e] truncate mt-0.5">
          {value}
        </p>
        {helper && (
          <p className="text-[10px] sm:text-[11px] font-normal text-slate-500 line-clamp-1 mt-0.5">
            {helper}
          </p>
        )}
      </div>
    </div>
  );
}


/* ==========================================================================
   Food-admin look (matches the Food "Operations Command" MetricCard): tinted accent wash, 10px
   tracked uppercase label, bold value, 10px helper, icon in a white rounded chip on the right.
   Same props as before; the old card is still available as LegacyStatCard.
   ========================================================================== */
// Manager-panel palette: full coloured border + tinted icon chip, one hue per card.
const HUES = {
  emerald: "#16a34a", green: "#16a34a", lime: "#65a30d",
  amber: "#f59e0b", yellow: "#eab308", orange: "#f97316",
  blue: "#3b82f6", sky: "#0ea5e9", cyan: "#06b6d4", teal: "#14b8a6",
  indigo: "#6366f1", purple: "#a855f7", violet: "#8b5cf6", fuchsia: "#d946ef",
  rose: "#ef4444", red: "#ef4444", pink: "#ec4899",
};
const CYCLE = ["#16a34a", "#f59e0b", "#3b82f6", "#a855f7", "#14b8a6", "#ef4444", "#f97316"];
const pickHue = (key) => {
  let h = 0;
  for (const ch of String(key || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CYCLE[h % CYCLE.length];
};
// accent may be a tailwind tint like "bg-emerald-200/40"; unknown -> stable colour from the title
const hueFromAccent = (accent) => HUES[String(accent || "").match(/-(?:bg|text|border)?-?([a-z]+)-\d/)?.[1]] || HUES[String(accent || "").match(/([a-z]+)-\d{2,3}/)?.[1]];

export default function StatCard({
  title,
  value,
  helper,
  icon,
  to,
  canAccess,
  onClick,
  trend,
  trendDirection = "up",
  accent,
  className,
}) {
  const navigate = useNavigate();
  if (to && canAccess && !canAccess(to)) return null;

  const clickable = Boolean(to || onClick);
  const handleClick = () => {
    if (to) navigate(to);
    else if (onClick) onClick();
  };
  const hue = hueFromAccent(accent) || pickHue(title);

  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? handleClick : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleClick();
              }
            }
          : undefined
      }
      style={{ borderColor: hue, borderWidth: 1.5, boxShadow: `0 1px 2px rgb(0 0 0 / 0.04), 0 10px 20px -14px ${hue}` }}
      className={cn(
        "group relative overflow-hidden rounded-2xl border-solid bg-[#ffffff] transition-all duration-300",
        clickable && "cursor-pointer hover:-translate-y-0.5 active:scale-[0.99]",
        className
      )}
    >
      <div className="mgr-kpi-body relative z-10 flex items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0 flex-1">
          <p className="mb-1.5 truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">{title}</p>
          <p className="mgr-kpi-value mb-1 truncate text-[1.65rem] font-extrabold leading-tight tracking-tight text-neutral-900" style={{ fontSize: "1.65rem", fontWeight: 800, color: "#111827", lineHeight: 1.2 }}>{value}</p>
          {helper && <p className="line-clamp-1 text-xs font-medium text-neutral-500">{helper}</p>}
          {trend && (
            <span
              className={cn(
                "mt-1 inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                trendDirection === "up" ? "bg-emerald-100/80 text-emerald-700" : "bg-rose-100/80 text-rose-700"
              )}
            >
              {trendDirection === "up" ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
              {trend}
            </span>
          )}
        </div>
        {icon && (
          <div
            className="mgr-kpi-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: `${hue}1f`, color: hue }}
          >
            {icon}
          </div>
        )}
      </div>
    </div>
  );
}
