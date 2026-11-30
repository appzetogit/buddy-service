/**
 * BLAZE chart theme tokens.
 *
 * Mirrors the EXISTING Blaze Food/Admin brand tokens (global.css):
 *   primary  = #52525B (--primary / --color-orange-500)
 *   hover    = #18181B (--color-primary-hover)
 *   light    = #FFEDED (--secondary / --color-orange-50)
 *   success  = #16A34A (--color-accent-green)
 *   border   = #EDE8E0 (--border, warm paper)
 *   muted    = #5C5247 (--muted-foreground)
 * No new red is introduced — charts use the exact same brand red as the
 * rest of the Blaze Admin. This is NOT a component, only constants.
 */
export const BLAZE_CHART = {
  // Brand theme: logo green, black and white (+ neutral greys).
  primary: "#16A34A",
  primaryHover: "#15803D",
  primaryLight: "#DCFCE7",
  success: "#16A34A",
  warning: "#71717A",
  info: "#18181B",
  danger: "#18181B",
  violet: "#86EFAC",

  grid: "#E4E4E7",
  axis: "#52525B",

  // Ordered categorical palette for multi-series charts
  series: ["#16A34A", "#18181B", "#86EFAC", "#71717A", "#15803D", "#D4D4D8"],

  // Shared modern tooltip / cursor styling
  tooltip: {
    contentStyle: {
      background: "#FFFFFF",
      border: "1px solid #EDE8E0",
      borderRadius: 14,
      boxShadow: "0 12px 28px -12px rgba(16,24,40,0.18)",
      padding: "10px 12px",
    },
    labelStyle: {
      color: "#1A1A1A",
      fontWeight: 600,
      marginBottom: 4,
      fontSize: 12,
    },
    itemStyle: { color: "#1A1A1A", fontSize: 12 },
    cursor: { fill: "rgba(255,0,0,0.05)" },
    lineCursor: { stroke: "rgba(255,0,0,0.25)", strokeWidth: 1 },
  },
};

export default BLAZE_CHART;
