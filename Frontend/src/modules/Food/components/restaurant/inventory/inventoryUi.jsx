import { Package as PackageIcon } from "lucide-react"
import { PanelSurface } from "@food/components/restaurant/panel/panelUi"
import StatCard from "@shared/components/admin/StatCard";

export function InventoryStatCard({ label, value, tone = "default" }) {
  const accent = { success: "text-emerald-600", warning: "text-amber-600", muted: "text-purple-600" }[tone] || "text-blue-600"
  return <StatCard title={label} value={value} accent={accent} icon={<PackageIcon className="h-5 w-5" />} />
}

export function InventoryStatsRow({ activeTab, stats }) {
  const isAddons = activeTab === "add-ons"

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {isAddons ? (
        <>
          <InventoryStatCard label="Add-ons" value={stats.addons} />
          <InventoryStatCard label="Live" value={stats.addonsLive} tone="success" />
          <InventoryStatCard label="Pending" value={stats.addonsPending} tone="warning" />
          <InventoryStatCard label="Paused" value={stats.addonsPaused} tone="muted" />
        </>
      ) : (
        <>
          <InventoryStatCard label="Categories" value={stats.categories} />
          <InventoryStatCard label="Menu items" value={stats.total} />
          <InventoryStatCard label="In stock" value={stats.inStock} tone="success" />
          <InventoryStatCard label="Paused" value={stats.paused} tone="warning" />
        </>
      )}
    </div>
  )
}

export function InventoryEmptyState({ title, description }) {
  return (
    <PanelSurface className="border-dashed px-6 py-14 text-center">
      <p className="text-base font-semibold text-gray-900">{title}</p>
      <p className="mt-2 text-sm text-gray-500">{description}</p>
    </PanelSurface>
  )
}
