import { useState, useEffect } from "react"
import { Outlet, useLocation } from "react-router-dom"
import AdminSidebar from "./AdminSidebar"
import AdminNavbar from "./AdminNavbar"
import { API_BASE_URL } from "@food/api/config"
// Makes Marketplace + Taxi admin pages look like the Food admin (scoped to .admin-food-look below).
import "@/shared/styles/admin-food-look.css"
// Logo colours only (green / black / white) across the whole admin - see the file header.
import "@/shared/styles/admin-brand-theme.css"
// Manager-panel look (white sidebar, light-green page, soft cards) - loaded last so it wins.
import "@/shared/styles/admin-manager-look.css"
import { installTableSort } from "@/shared/utils/tableSort"
const debugLog = (...args) => {}
const debugWarn = (...args) => {}
const debugError = (...args) => {}


export default function AdminLayout() {
  const location = useLocation();
  const isQuickCommerce = location.pathname.startsWith("/admin/quick-commerce");
  const isTaxi = location.pathname.startsWith("/admin/taxi");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Brand theme (green / black / white) is active only while an admin screen is mounted.
  useEffect(() => {
    document.documentElement.classList.add("admin-brand-theme")
    return () => document.documentElement.classList.remove("admin-brand-theme")
  }, [])

  // Get initial collapsed state from localStorage to set initial margin
  useEffect(() => {
    try {
      const saved = localStorage.getItem('admin_sidebar_state')
      if (saved !== null) {
        const state = JSON.parse(saved)
        if (state && typeof state.isCollapsed !== 'undefined') {
          setIsSidebarCollapsed(state.isCollapsed)
        }
      }
    } catch (e) {
      debugError('Error loading sidebar collapsed state:', e)
    }
  }, [])

  // sort arrows in every admin table header
  useEffect(() => installTableSort(document), [])

  const handleCollapseChange = (collapsed) => {
    setIsSidebarCollapsed(collapsed)
  }

  return (
    <div className="admin-shell h-screen flex overflow-hidden">
      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-gray-900/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <AdminSidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onCollapseChange={handleCollapseChange}
      />

      {/* Main Content Area */}
      <div className={`
        flex-1 flex min-h-0 flex-col transition-all duration-300 ease-in-out min-w-0
        ${isSidebarCollapsed ? 'lg:ml-20' : 'lg:ml-72'}
      `}>
        {/* Top Navbar */}
        <AdminNavbar onMenuClick={() => setSidebarOpen(!sidebarOpen)} />

        {/* Backend disconnected banner */}
        {!API_BASE_URL && (
          <div className="w-full bg-amber-100 border-b border-amber-300 px-4 py-2 text-center text-sm text-amber-900">
            Backend disconnected. Data is not live.
          </div>
        )}

        {/* Page Content */}
        <main className="flex-1 min-h-0 w-full max-w-full overflow-x-hidden overflow-y-auto">
          {/* Quick Commerce pages (ported from Blaze) expect ambient page padding from the layout;
              Food pages already pad themselves per-page, so only QC gets it here. */}
          {isQuickCommerce || isTaxi ? (
            <div className="admin-food-look p-4 sm:p-6">
              <Outlet />
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>
    </div>
  );
}


