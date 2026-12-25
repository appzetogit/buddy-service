import { useState, useEffect, useMemo } from "react"
import { Link, useLocation } from "react-router-dom"
import {
  Search,
  FileText,
  Calendar,
  Clock,
  Receipt,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Link as LinkIcon,
  UtensilsCrossed,
  Building2,
  FolderTree,
  Plus,
  Utensils,
  Megaphone,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  X,
  LayoutDashboard,
  Gift,
  IndianRupee as DollarSign,
  Image,
  Bell,
  MessageSquare,
  Mail,
  Users,
  Wallet,
  Award,
  Crown,
  Truck,
  Package,
  CreditCard,
  Settings,
  UserCog,
  User,
  Globe,
  Palette,
  Camera,
  LogIn,
  Database,
  Zap,
  Phone,
  IndianRupee,
  PiggyBank,
  Lock,
  Car,
  ShieldCheck,
  Briefcase,
  Bus,
  Gavel,
  Home,
  Layers,
  MessageCircle,
  Monitor,
  Settings2,
  Share2,
  ShieldAlert,
  Smartphone,
  TrendingUp,
  PlusCircle,
  Star,
} from "lucide-react"
import { cn } from "@food/utils/utils"
import { Input } from "@food/components/ui/input"
import { adminSidebarMenu } from "@food/utils/adminSidebarMenu"
import { quickAdminSidebarMenu } from "@food/utils/quickAdminSidebarMenu"
import { taxiAdminSidebarMenu } from "@food/utils/taxiAdminSidebarMenu"
import { canAccessModule, filterMenuByAccess, isEmployeeAdmin } from "@food/utils/adminAccess"
import BusinessLogo from "@food/components/BusinessLogo"
import { API_BASE_URL } from "@food/api/config"
import { createRealtimeSocket } from "@/services/socket/createRealtimeSocket"
import { useAdminBadgeStore } from "@food/store/adminBadgeStore"
import { badgeCount, markSeen } from "@food/utils/adminBadges"
import { toast } from "sonner"
const debugLog = (...args) => {}
const debugWarn = (...args) => {}
const debugError = (...args) => {}


// Icon mapping
const iconMap = {
  LayoutDashboard,
  UtensilsCrossed,
  Building2,
  FileText,
  Calendar,
  Clock,
  Receipt,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Link: LinkIcon,
  FolderTree,
  Plus,
  Utensils,
  Megaphone,
  Gift,
  DollarSign,
  Image,
  Bell,
  MessageSquare,
  Mail,
  Users,
  Wallet,
  Award,
  Crown,
  Truck,
  Package,
  CreditCard,
  Settings,
  UserCog,
  User,
  Globe,
  Palette,
  Camera,
  LogIn,
  Database,
  Zap,
  Phone,
  IndianRupee,
  PiggyBank,
  Lock,
  X,
  ShieldCheck,
  // Taxi admin menu icons
  Briefcase,
  Bus,
  Gavel,
  Home,
  House: Home, // lucide exposes Home under the name "House"
  Layers,
  MessageCircle,
  Monitor,
  Settings2,
  Share2,
  ShieldAlert,
  Smartphone,
  TrendingUp,
  PlusCircle,
  Star,
}

// Roles & employees live in their own tab (main admin only).
const accessAdminSidebarMenu = [
  {
    type: "section",
    label: "ACCESS CONTROL",
    items: [
      { type: "link", label: "Roles & Permissions", path: "/admin/access/roles", icon: "ShieldCheck" },
      { type: "link", label: "Employees", path: "/admin/access/employees", icon: "UserCog" },
    ],
  },
]

// Icon in a small rounded tile; the active item's tile is solid green (Manager-panel look).
const NavIcon = ({ Icon, active }) => (
  <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors", active ? "bg-green-600 text-white" : "bg-neutral-100 text-neutral-500")}>
    <Icon className="h-4 w-4" />
  </span>
)

export default function AdminSidebar({ isOpen = false, onClose, onCollapseChange }) {
  const location = useLocation()
  const isQuickCommerce = location.pathname.startsWith("/admin/quick-commerce")
  const isTaxi = location.pathname.startsWith("/admin/taxi")
  const isAccess = location.pathname.startsWith("/admin/access")
  const employee = isEmployeeAdmin()
  const baseMenu = isAccess ? accessAdminSidebarMenu : isTaxi ? taxiAdminSidebarMenu : isQuickCommerce ? quickAdminSidebarMenu : adminSidebarMenu
  const filterHiddenItems = (menuList = []) => {
    return menuList
      .filter((item) => !item.hidden)
      .map((item) => {
        if (item.items) {
          return { ...item, items: filterHiddenItems(item.items) }
        }
        if (item.subItems) {
          return { ...item, subItems: item.subItems.filter((sub) => !sub.hidden) }
        }
        return item
      })
      .filter((item) => {
        if (item.type === "section" && item.items) {
          return item.items.length > 0
        }
        if (item.type === "expandable" && item.subItems) {
          return item.subItems.length > 0
        }
        return true
      })
  }

  // Employees only see the pages their role grants (the main admin sees everything).
  const activeMenu = useMemo(() => filterHiddenItems(filterMenuByAccess(baseMenu)), [baseMenu, location.pathname])
  const [searchQuery, setSearchQuery] = useState("")
  const badges = useAdminBadgeStore((state) => state.badges)

  // Opening a "new since last visit" page clears its count.
  useEffect(() => {
    if (markSeen(location.pathname)) useAdminBadgeStore.getState().fetchBadges(true)
  }, [location.pathname])

  // Live counts: the server signals on any change; the slow poll covers a dropped socket.
  useEffect(() => {
    const refresh = () => useAdminBadgeStore.getState().fetchBadges(true)
    refresh()
    const timer = setInterval(refresh, 60000)
    const realtime = createRealtimeSocket({ apiBaseUrl: API_BASE_URL, module: "admin" })
    realtime?.socket.on("admin_badges_changed", refresh)
    realtime?.socket.on("connect", refresh)
    return () => {
      clearInterval(timer)
      realtime?.destroy()
    }
  }, [])

  // Get initial states from consolidated admin_sidebar_state
  const getInitialStates = () => {
    try {
      const saved = localStorage.getItem('admin_sidebar_state')
      if (saved) {
        return JSON.parse(saved)
      }
    } catch (e) {
      debugError('Error loading sidebar state:', e)
    }
    return { isCollapsed: false, expandedSections: {} }
  }

  const [isCollapsed, setIsCollapsed] = useState(() => getInitialStates().isCollapsed)
  const [expandedSections, setExpandedSections] = useState(() => {
    const initialState = getInitialStates().expandedSections
    if (Object.keys(initialState || {}).length > 0) return initialState

    // Generate defaults if empty
    const state = {}
    activeMenu.forEach((item) => {
      if (item.type === "section") {
        item.items.forEach((subItem) => {
          if (subItem.type === "expandable") {
            state[subItem.label.toLowerCase().replace(/\s+/g, "")] = false
          }
        })
      }
    })
    return state
  })

  // Save states to consolidated localStorage and notify parent
  useEffect(() => {
    try {
      const currentState = JSON.parse(localStorage.getItem('admin_sidebar_state') || '{}')
      localStorage.setItem('admin_sidebar_state', JSON.stringify({
        ...currentState,
        isCollapsed
      }))
      if (onCollapseChange) {
        onCollapseChange(isCollapsed)
      }
    } catch (e) {
      debugError('Error saving sidebar collapsed state:', e)
    }
  }, [isCollapsed, onCollapseChange])

  // Notify parent on initial load
  useEffect(() => {
    if (onCollapseChange) {
      onCollapseChange(isCollapsed)
    }
  }, [])

  const toggleCollapse = () => {
    setIsCollapsed(prev => !prev)
  }

  // expandedSections state is initialized above in getInitialStates consolidation


  // Filter menu items based on search query
  const filteredMenuData = useMemo(() => {
    if (!searchQuery.trim()) {
      return activeMenu
    }

    const query = searchQuery.toLowerCase().trim()
    const filtered = []

    activeMenu.forEach((item) => {
      if (item.type === "link") {
        if (item.label.toLowerCase().includes(query)) {
          filtered.push(item)
        }
      } else if (item.type === "section") {
        const filteredItems = []

        item.items.forEach((subItem) => {
          if (subItem.type === "link") {
            if (subItem.label.toLowerCase().includes(query)) {
              filteredItems.push(subItem)
            }
          } else if (subItem.type === "expandable") {
            const matchesLabel = subItem.label.toLowerCase().includes(query)
            const matchingSubItems = subItem.subItems?.filter(
              (si) => si.label.toLowerCase().includes(query)
            ) || []

            if (matchesLabel || matchingSubItems.length > 0) {
              filteredItems.push({
                ...subItem,
                subItems: matchesLabel ? subItem.subItems : matchingSubItems,
              })
            }
          }
        })

        if (filteredItems.length > 0) {
          filtered.push({
            ...item,
            items: filteredItems,
          })
        }
      }
    })

    return filtered
  }, [searchQuery, activeMenu])

  // Auto-expand sections with matches when searching
  useEffect(() => {
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim()

      setExpandedSections((prev) => {
        const newExpandedState = { ...prev }

        activeMenu.forEach((item) => {
          if (item.type === "section") {
            item.items.forEach((subItem) => {
              if (subItem.type === "expandable") {
                const matchesLabel = subItem.label.toLowerCase().includes(query)
                const hasMatchingSubItems = subItem.subItems?.some(
                  (si) => si.label.toLowerCase().includes(query)
                )

                if (matchesLabel || hasMatchingSubItems) {
                  const sectionKey = subItem.label.toLowerCase().replace(/\s+/g, "")
                  newExpandedState[sectionKey] = true
                }
              }
            })
          }
        })

        return newExpandedState
      })
    }
  }, [searchQuery, activeMenu])

  const isActive = (path, allPaths = []) => {
    const currentPath = location.pathname.replace(/\/+$/, "") || "/"
    const targetPath = String(path || "").replace(/\/+$/, "") || "/"
    const matchesPath = (candidatePath) =>
      currentPath === candidatePath || currentPath.startsWith(`${candidatePath}/`)

    // Dashboards sit at the root of their module, so they match only themselves.
    if (targetPath === "/admin" || targetPath === "/admin/food" || targetPath === "/admin/quick-commerce") {
      return currentPath === targetPath
    }

    // For subItems, check if this is the most specific match
    if (allPaths.length > 0) {
      // Sort paths by length (longest first) to find most specific match
      const sortedPaths = [...allPaths].sort((a, b) => b.length - a.length)
      const bestMatch = sortedPaths.find((candidatePath) =>
        matchesPath(String(candidatePath || "").replace(/\/+$/, "") || "/")
      )
      return (String(bestMatch || "").replace(/\/+$/, "") || "/") === targetPath
    }

    return matchesPath(targetPath)
  }

  useEffect(() => {
    try {
      const currentState = JSON.parse(localStorage.getItem('admin_sidebar_state') || '{}')
      localStorage.setItem('admin_sidebar_state', JSON.stringify({
        ...currentState,
        expandedSections
      }))
    } catch (e) {
      debugError('Error saving sidebar state:', e)
    }
  }, [expandedSections])

  const toggleSection = (sectionKey) => {
    setExpandedSections((prev) => {
      const isCurrentlyOpen = Boolean(prev[sectionKey])
      const keys = Array.from(new Set([...Object.keys(prev), sectionKey]))

      // Accordion behavior:
      // 1) If current section is open -> close it.
      // 2) If current section is closed -> open it and close all others.
      if (isCurrentlyOpen) {
        return {
          ...prev,
          [sectionKey]: false,
        }
      }

      const next = {}
      keys.forEach((key) => {
        next[key] = key === sectionKey
      })
      return next
    })
  }

  const renderMenuItem = (item, index, isInSection = false) => {
    if (item.type === "link") {
      const Icon = iconMap[item.icon] || Utensils
      return (
        <Link
          key={index}
          to={item.path}
          onClick={() => {
            if (window.innerWidth < 1024 && onClose) {
              onClose()
            }
          }}
          className={cn(
            "flex items-center gap-3 px-2.5 py-1.5 rounded-xl transition-all duration-300 ease-out menu-item-animate text-left",
            isInSection ? "text-sm font-semibold" : "text-sm",
            isActive(item.path)
              ? "bg-green-50 text-green-800 font-semibold"
              : "text-neutral-700 hover:bg-neutral-100",
            isCollapsed && "justify-center px-2"
          )}
          style={{ animationDelay: `${index * 0.05}s` }}
          title={isCollapsed ? item.label : undefined}
        >
          <NavIcon Icon={Icon} active={isActive(item.path)} />
          {!isCollapsed && (
            <div className="flex-1 flex items-center justify-between overflow-hidden">
              <span className={cn("text-left truncate", isInSection ? "font-semibold" : "font-medium")}>
                {item.label}
              </span>
              {badgeCount(item, badges) > 0 && (
                <span className="shrink-0 bg-[#dc2626] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full ml-1 min-w-[18px] text-center">
                  {badgeCount(item, badges) > 99 ? "99+" : badgeCount(item, badges)}
                </span>
              )}
              {isActive(item.path) && <span className="ml-2 h-5 w-1 shrink-0 rounded-full bg-green-600" />}
            </div>
          )}
          {isCollapsed && badgeCount(item, badges) > 0 && (
            <span className="absolute top-0 right-0 w-2.5 h-2.5 bg-[#dc2626] rounded-full border-2 border-white animate-pulse" />
          )}
        </Link>
      )
    }

    if (item.type === "expandable") {
      const Icon = iconMap[item.icon] || Utensils
      const sectionKey = item.label.toLowerCase().replace(/\s+/g, "")
      const isExpanded = expandedSections[sectionKey] || false

      if (isCollapsed) {
        return (
          <div key={index} className="menu-item-animate" style={{ animationDelay: `${index * 0.05}s` }}>
            <button
              onClick={() => toggleSection(sectionKey)}
              className={cn(
                "w-full flex items-center justify-center px-2 py-2 rounded-xl transition-all duration-300 ease-out text-sm font-medium",
                "text-neutral-800 hover:bg-neutral-100"
              )}
              title={item.label}
            >
              <div className="relative">
                <NavIcon Icon={Icon} />
                {badgeCount(item, badges) > 0 && (
                  <span className="absolute top-0 right-0 w-2.5 h-2.5 bg-[#dc2626] rounded-full border-2 border-white animate-pulse" />
                )}
              </div>
            </button>
          </div>
        )
      }

      return (
        <div key={index} className="menu-item-animate" style={{ animationDelay: `${index * 0.05}s` }}>
          <button
            onClick={() => toggleSection(sectionKey)}
            className={cn(
              "w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl transition-all duration-300 ease-out text-sm font-medium text-left",
              "text-neutral-800 hover:bg-neutral-100"
            )}
          >
            <div className="flex items-center gap-3 text-left flex-1 min-w-0">
              <NavIcon Icon={Icon} />
              <span className="font-medium text-left truncate">{item.label}</span>
              {badgeCount(item, badges) > 0 && (
                <span className="shrink-0 bg-[#dc2626] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full ml-1 min-w-[18px] text-center">
                  {badgeCount(item, badges) > 99 ? "99+" : badgeCount(item, badges)}
                </span>
              )}
            </div>
            <div className="transition-transform duration-300 shrink-0" style={{ transform: isExpanded ? 'rotate(0deg)' : 'rotate(-90deg)' }}>
              <ChevronDown className="w-4 h-4 shrink-0 text-neutral-400" />
            </div>
          </button>
          {isExpanded && item.subItems && (
            <div className="ml-5 mt-1 space-y-1 border-neutral-800/60 pl-3 submenu-animate overflow-hidden">
              {item.subItems.map((subItem, subIndex) => {
                const allSubPaths = item.subItems.map(si => si.path)
                return (
                  <Link
                    key={subIndex}
                    to={subItem.path}
                    onClick={() => {
                      if (window.innerWidth < 1024 && onClose) {
                        onClose()
                      }
                    }}
                    className={cn(
                      "flex items-center gap-2 px-3 py-1.5 rounded-md transition-all duration-300 ease-out text-sm font-normal text-left",
                      isActive(subItem.path, allSubPaths)
                        ? "bg-green-50 text-green-800 font-semibold"
                        : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                    )}
                    style={{ animationDelay: `${subIndex * 0.03}s` }}
                  >
                    <span className={cn(
                      "w-1.5 h-1.5 rounded-full shrink-0 transition-all duration-300",
                      isActive(subItem.path, allSubPaths) ? "bg-green-600 scale-125" : "bg-neutral-300"
                    )}></span>
                    <span className="text-left flex-1 truncate">{subItem.label}</span>
                    {badgeCount(subItem, badges) > 0 && (
                      <span className="shrink-0 bg-[#dc2626] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full ml-1 min-w-[18px] text-center">
                        {badgeCount(subItem, badges) > 99 ? "99+" : badgeCount(subItem, badges)}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          )}
        </div>
      )
    }

    return null
  }

  return (
    <>
      <style>{`
        @keyframes slideIn {
          from {
            opacity: 0;
            transform: translateX(-10px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
        
        @keyframes fadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }
        
        @keyframes expandDown {
          from {
            opacity: 0;
            max-height: 0;
            transform: translateY(-10px);
          }
          to {
            opacity: 1;
            max-height: 500px;
            transform: translateY(0);
          }
        }
        
        .menu-item-animate {
          animation: slideIn 0.3s ease-out forwards;
        }
        
        .submenu-animate {
          animation: expandDown 0.3s ease-out forwards;
        }
        
        .admin-sidebar-scroll {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
        }
        
        .admin-sidebar-scroll::-webkit-scrollbar {
          width: 2px;
        }
        .admin-sidebar-scroll::-webkit-scrollbar-track {
          background: transparent;
        }
        .admin-sidebar-scroll::-webkit-scrollbar-thumb {
          background: rgba(0, 0, 0, 0.18);
          border-radius: 10px;
          transition: background 0.2s ease;
        }
        .admin-sidebar-scroll::-webkit-scrollbar-thumb:hover {
          background: rgba(0, 0, 0, 0.3);
        }
        .admin-sidebar-scroll:hover::-webkit-scrollbar {
          width: 6px;
        }
        .admin-sidebar-scroll {
          scrollbar-width: thin;
          scrollbar-color: rgba(0, 0, 0, 0.2) transparent;
        }
      `}</style>
      <div
        className={cn(
          "bg-white border-r border-neutral-200 h-screen fixed left-0 top-0 z-50 flex flex-col overflow-hidden",
          "transform transition-all duration-300 ease-in-out",
          "lg:translate-x-0",
          isOpen ? "translate-x-0" : "-translate-x-full",
          isCollapsed ? "w-20" : "w-72"
        )}
      >
        {/* Header with Logo and Brand */}
        <div className="shrink-0 px-3 py-3 border-b border-neutral-200 bg-white animate-[fadeIn_0.4s_ease-out]">
          <div className="flex items-center justify-between mb-3">
            {!isCollapsed && (
              <div className="flex items-center gap-2 animate-[slideIn_0.3s_ease-out]">
                <div className="w-24 h-12 rounded-lg flex items-center justify-center shadow-black/20">
                  <BusinessLogo
                    className="w-24 h-10 object-contain text-xs font-semibold text-neutral-900 px-2 truncate"
                    fallback="name"
                  />
                </div>
              </div>
            )}
            {isCollapsed && (
              <div className="w-full flex items-center justify-center">
                <div className="w-10 h-10 rounded-lg bg-neutral-50 flex items-center justify-center ring-1 ring-neutral-200">
                  <BusinessLogo
                    className="w-10 h-10 object-contain"
                    fallback="logo"
                  />
                </div>
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                onClick={toggleCollapse}
                className="text-neutral-500 hover:text-neutral-900 transition-all duration-200 hover:scale-110 p-1.5 rounded-lg hover:bg-neutral-100"
                title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {isCollapsed ? (
                  <ChevronRight className="w-4 h-4" />
                ) : (
                  <ChevronLeft className="w-4 h-4" />
                )}
              </button>
              <button
                onClick={onClose}
                className="lg:hidden text-neutral-500 hover:text-neutral-900 transition-all duration-200 hover:scale-110"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Admin Panel Label */}
          {!isCollapsed && (
            <div className="mb-3 animate-[slideIn_0.4s_ease-out_0.1s_both]">
              <h2 className="text-sm font-semibold text-neutral-500 uppercase tracking-wider text-left">
                Admin Panel
              </h2>
            </div>
          )}

          {/* Food / Marketplace / Taxi / Access module switcher — swaps the whole menu below */}
          {!isCollapsed && (() => {
            const food = !isQuickCommerce && !isTaxi && !isAccess
            const tabs = [
              { key: "food", to: "/admin/food", label: "Food", Icon: UtensilsCrossed, active: food },
              { key: "quick", to: "/admin/quick-commerce", label: "Marketplace", Icon: Package, active: isQuickCommerce },
              { key: "taxi", to: "/admin/taxi/dashboard", label: "Taxi", Icon: Car, active: isTaxi },
            ].filter((tab) => canAccessModule(tab.key))
            if (!employee) tabs.push({ key: "access", to: "/admin/access/roles", label: "Access", Icon: ShieldCheck, active: isAccess })
            return (
              <div className="mb-3 grid grid-cols-2 items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-100 p-1 animate-[slideIn_0.4s_ease-out_0.15s_both]">
                {tabs.map(({ key, to, label, Icon, active }, idx) => (
                  <Link
                    key={key}
                    to={to}
                    className={cn(
                      "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold uppercase tracking-wide transition-all",
                      tabs.length % 2 === 1 && idx === tabs.length - 1 && "col-span-2",
                      active ? "bg-green-600 text-white shadow" : "text-neutral-500 hover:text-neutral-900"
                    )}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </Link>
                ))}
              </div>
            )
          })()}

            {/* Search Bar */}
          {!isCollapsed && (
            <div className="relative animate-[slideIn_0.4s_ease-out_0.2s_both]">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-neutral-400 w-4 h-4 z-10 transition-colors duration-200" />
              <Input
                type="text"
                placeholder="Search Menu..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={cn(
                  "w-full pl-9 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-green-600/30 focus:border-green-600 transition-all duration-200 text-left",
                  searchQuery ? "pr-9" : "pr-3"
                )}
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 text-neutral-400 hover:text-neutral-900 transition-all duration-200 hover:scale-110 z-10"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

        </div>

        {/* Navigation Menu */}
        <nav className="admin-sidebar-scroll flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-3 py-3 space-y-2">
          {filteredMenuData.length === 0 && searchQuery.trim() ? (
            <div className="px-3 py-12 text-left animate-[fadeIn_0.4s_ease-out]">
              <p className="text-neutral-600 text-sm font-medium text-left">No menu items found</p>
              <p className="text-neutral-500 text-sm mt-2 text-left">Try a different search term</p>
            </div>
          ) : (
            filteredMenuData.map((item, index) => {
              if (item.type === "link") {
                return renderMenuItem(item, index)
              }

              if (item.type === "section") {
                return (
                  <div
                    key={index}
                    className={cn(
                      index > 0 ? "mt-4 pt-4 border-t border-neutral-200" : "",
                      "animate-[fadeIn_0.4s_ease-out]"
                    )}
                    style={{ animationDelay: `${index * 0.1}s` }}
                  >
                      <div className="px-3 py-2 mb-2 flex items-center justify-between">
                        <span className="text-neutral-400 font-semibold text-[11px] uppercase tracking-[0.15em] text-left">
                          {item.label}
                        </span>
                        {badgeCount(item, badges) > 0 && (
                          <span className="shrink-0 bg-[#dc2626] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                            {badgeCount(item, badges) > 99 ? "99+" : badgeCount(item, badges)}
                          </span>
                        )}
                      </div>
                    <div className="space-y-1">
                      {item.items.map((subItem, subIndex) => renderMenuItem(subItem, `${index}-${subIndex}`, true))}
                    </div>
                  </div>
                )
              }

              return null
            })
          )}
        </nav>
      </div>
    </>
  )
}


