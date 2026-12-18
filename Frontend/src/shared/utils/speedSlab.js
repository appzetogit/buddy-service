/** The km range an option covers when "auto apply by distance" is on (same rule as the server). */
export function speedSlabLabel(options, option) {
  if (option?.isEnabled === false) return "Disabled option, not used";
  const active = (options || []).filter((o) => o && o.isEnabled !== false);
  const slabs = active.map((o) => Number(o.maxDistanceKm)).filter((km) => km > 0).sort((a, b) => a - b);
  const max = Number(option?.maxDistanceKm);
  if (max > 0) return `Applies from ${slabs[slabs.indexOf(max) - 1] || 0} km up to ${max} km`;
  return slabs.length ? `Applies above ${slabs[slabs.length - 1]} km` : "Set a km limit to create the slab";
}
