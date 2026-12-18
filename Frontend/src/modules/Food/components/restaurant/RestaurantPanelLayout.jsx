import { useState } from "react"
import usePanelLook from "@/shared/hooks/usePanelLook"
import { Outlet, useLocation } from "react-router-dom"
import RestaurantSidebar from "./RestaurantSidebar"
import RestaurantNavbar from "./RestaurantNavbar"
import VerificationChecklist from "@shared/components/VerificationChecklist"

export default function RestaurantPanelLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const location = useLocation()
  usePanelLook()

  return (
    <div className="rt-panel-bg admin-shell min-h-screen">
      <RestaurantSidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="lg:ml-[270px]">
        {/* Same header as live orders: restaurant name, location, status, actions */}
        <div className="sticky top-0 z-50 bg-white lg:hidden">
          <RestaurantNavbar
            showNotifications
            onMenuClick={() => setSidebarOpen(true)}
          />
        </div>

        <VerificationChecklist url="/food/restaurant" module="restaurant" className="m-3" />

        <main key={location.pathname} className="admin-food-look min-h-screen">
          <Outlet
            context={{
              openSidebar: () => setSidebarOpen(true),
              closeSidebar: () => setSidebarOpen(false),
            }}
          />
        </main>
      </div>
    </div>
  )
}
