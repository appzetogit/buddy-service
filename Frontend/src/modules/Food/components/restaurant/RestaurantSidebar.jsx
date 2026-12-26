import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useNavigate, useLocation } from "react-router-dom"
import { LogOut, Store, X } from "lucide-react"
import OutletSwitcher from "@food/components/restaurant/OutletSwitcher"
import { SIDEBAR_SECTIONS, findActiveNavItem } from "@food/utils/restaurantNavConfig"
import { useRestaurantSession } from "@food/context/RestaurantSessionContext"
import useRestaurantLogout from "@food/hooks/useRestaurantLogout"

const allSidebarItems = SIDEBAR_SECTIONS.flatMap((section) => section.items)

export default function RestaurantSidebar({ isOpen = false, onClose }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { logout } = useRestaurantLogout()
  const activeItem = findActiveNavItem(allSidebarItems, pathname)
  const { restaurant } = useRestaurantSession()

  const restaurantName =
    restaurant?.restaurantName || restaurant?.name || "Partner panel"
  const ownerName =
    restaurant?.ownerName || restaurant?.contactPerson || restaurant?.owner?.name || "Restaurant owner"

  const imageUrl = restaurant?.profileImage?.url || (typeof restaurant?.profileImage === "string" ? restaurant.profileImage : "")
  const [imageFailed, setImageFailed] = useState(false)
  useEffect(() => setImageFailed(false), [imageUrl])
  const isPureVeg = restaurant?.pureVegRestaurant

  const handleNavigate = (route) => {
    if (route !== pathname) navigate(route)
    onClose?.()
  }

  useEffect(() => {
    if (!isOpen) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [isOpen, onClose])

  const sidebar = (
    <div className="restaurant-theme">
      {/* Transparent click-catcher only — no dark overlay color */}
      <button
        type="button"
        className={`fixed inset-0 z-[90] bg-transparent transition-opacity duration-300 lg:hidden ${
          isOpen ? "pointer-events-auto" : "pointer-events-none"
        }`}
        onClick={onClose}
        aria-label="Close navigation"
        tabIndex={isOpen ? 0 : -1}
      />

      <aside
        className={`
          rt-sidebar fixed inset-y-0 left-0 z-[100] flex w-[min(270px,86vw)] flex-col
          border-r border-[var(--rt-border)] bg-white
          transition-transform duration-300 ease-in-out
          lg:translate-x-0
          ${isOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full lg:translate-x-0"}
        `}
        aria-hidden={!isOpen}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--rt-border)] px-4 py-4 sm:px-5 sm:py-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--rt-primary-soft)] text-[var(--rt-primary-strong)] sm:h-11 sm:w-11">
              {imageUrl && !imageFailed ? (
                <img src={imageUrl} alt="" onError={() => setImageFailed(true)} className="h-full w-full rounded-2xl object-cover" />
              ) : (
                <Store className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-gray-900">{restaurantName}</p>
              {typeof isPureVeg === "boolean" ? (
                <span
                  className={`mt-0.5 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                    isPureVeg ? "border-green-600 text-green-700" : "border-red-500 text-red-600"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${isPureVeg ? "bg-green-600" : "bg-red-500"}`} />
                  {isPureVeg ? "Pure Veg" : "Veg & Non-Veg"}
                </span>
              ) : (
                <p className="text-xs text-gray-500">Restaurant panel</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-xl p-2 hover:bg-[var(--rt-primary-soft)] lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5 text-gray-600" />
          </button>
        </div>

        {/* Owners with several outlets: switch outlet / "All outlets" (hidden for one outlet) */}
        <div className="px-4 pt-3 empty:hidden"><OutletSwitcher inSidebar /></div>

        <nav className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 pb-4 pt-3 sm:space-y-5">
          {SIDEBAR_SECTIONS.map((section) => (
            <div key={section.key}>
              {section.label ? (
                <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  {section.label}
                </p>
              ) : null}
              <ul className="space-y-1">
                {section.items.map((item) => {
                  const Icon = item.icon
                  const isActive = activeItem?.id === item.id

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleNavigate(item.route)}
                        className={`
                          flex w-full items-center gap-3 rounded-xl px-2.5 py-1.5 text-left text-sm font-medium transition
                          ${isActive ? "rt-nav-active" : "rt-nav-idle"}
                        `}
                      >
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            isActive
                              ? "bg-green-600 text-white"
                              : "bg-neutral-100 text-neutral-500"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="flex-1">{item.label}</span>
                        {isActive && <span className="h-5 w-1 shrink-0 rounded-full bg-green-600" />}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-[var(--rt-border)] p-4">
          <div className="mb-3 flex items-center gap-3 rounded-2xl bg-[var(--rt-primary-soft)]/60 px-3 py-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--rt-primary-strong)] text-sm font-bold text-white">
              {ownerName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-gray-900">{ownerName}</p>
              <p className="text-xs text-gray-500">Owner</p>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--rt-border)] px-3 py-2.5 text-sm font-semibold text-gray-700 transition hover:border-[var(--rt-primary-strong)]/30 hover:bg-[var(--rt-primary-soft)] hover:text-[var(--rt-primary-strong)]"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </div>
      </aside>
    </div>
  )

  if (typeof document === "undefined") return null
  return createPortal(sidebar, document.body)
}
