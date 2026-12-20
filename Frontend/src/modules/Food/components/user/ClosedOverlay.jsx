import { getRestaurantAvailabilityStatus } from "@food/utils/restaurantAvailability"

/** "Closed" cover for a restaurant card image. Shows nothing when the list carries no timings. */
export default function ClosedOverlay({ restaurant }) {
  if (!restaurant?.outletTimings || getRestaurantAvailabilityStatus(restaurant).isOpen) return null
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/55">
      <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-gray-900">Closed now</span>
    </div>
  )
}
