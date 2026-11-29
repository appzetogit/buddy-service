import { cn } from "@food/utils/utils";

/**
 * PageHeader — standard top-of-page header for every admin page.
 * Hierarchy: eyebrow (optional) → title → description (optional) + actions slot.
 */
export function LegacyPageHeader({
  eyebrow,
  title,
  description,
  actions,
  children,
  className,
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between",
        className
      )}
    >
      <div className="min-w-0">
        {eyebrow && <p className="text-[10px] sm:text-[11px] font-medium uppercase tracking-wider text-slate-500">{eyebrow}</p>}
        {title && <h1 className={cn("text-lg sm:text-xl font-semibold text-[#1c1c1e] tracking-tight", eyebrow && "mt-0.5")}>{title}</h1>}
        {description && <p className="text-xs font-normal text-slate-500 mt-0.5">{description}</p>}
      </div>
      {(actions || children) && (
        <div className="flex flex-wrap items-center gap-2">{actions || children}</div>
      )}
    </div>
  );
}


/* Food-admin look: tracked eyebrow + text-2xl semibold title. `band` renders it as the shaded header strip
   (border-b, gradient) that sits at the top of a page shell, like Food's "Operations Command". */
export default function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  children,
  className,
  band = false,
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between",
        band
          ? "border-b border-neutral-200 bg-linear-to-br from-white via-neutral-50 to-neutral-100 px-6 py-5"
          : "rounded-xl border border-neutral-200 bg-white px-5 py-4 shadow-sm",
        className
      )}
    >
      <div className="min-w-0">
        {eyebrow && <p className="text-xs uppercase tracking-[0.2em] text-neutral-500">{eyebrow}</p>}
        {title && <h1 className="text-2xl font-semibold text-neutral-900">{title}</h1>}
        {description && <p className="mt-0.5 text-sm text-neutral-500">{description}</p>}
      </div>
      {(actions || children) && <div className="flex flex-wrap items-center gap-3">{actions || children}</div>}
    </div>
  );
}
