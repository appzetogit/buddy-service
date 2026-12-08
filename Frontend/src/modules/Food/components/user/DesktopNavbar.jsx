import { Link, useLocation, useNavigate } from "react-router-dom"
import { useEffect, useState, useRef, useMemo } from "react"
import { ChevronDown, ShoppingCart, Wallet, Search, Mic } from "lucide-react"
import { Button } from "@food/components/ui/button"
import { Input } from "@food/components/ui/input"
import { Switch } from "@food/components/ui/switch"
import { useLocation as useLocationHook } from "@food/hooks/useLocation"
import { useCart } from "@food/context/CartContext"
import { useLocationSelector, useSearchOverlay } from "./UserLayout"
import { useProfile } from "@food/context/ProfileContext"
import { FaLocationDot } from "react-icons/fa6"
import { AnimatePresence, motion } from "framer-motion"
import BusinessLogo from "@food/components/BusinessLogo"
import useLandingSettings from "@food/hooks/useLandingSettings"
import { ENABLE_DINING } from "@/shared/featureFlags"
import "@food/styles/landing.css"
const debugLog = (...args) => {}
const debugWarn = (...args) => {}
const debugError = (...args) => {}


export default function DesktopNavbar({ showLogo = true }) {
    const location = useLocation()
    const navigate = useNavigate()
    const { location: userLocation, loading: locationLoading } = useLocationHook()
    const { getCartCount } = useCart()
    const { openLocationSelector } = useLocationSelector()
    const { setSearchValue } = useSearchOverlay()
    const { vegMode, setVegMode } = useProfile()
    const [heroSearch, setHeroSearch] = useState("")
    const [hasScrolledPastBanner, setHasScrolledPastBanner] = useState(true)
    const { under250PriceLimit } = useLandingSettings()
    const navRef = useRef(null)
    const cartCount = getCartCount()


    // Show area if available, otherwise show city
    const areaName = userLocation?.area && userLocation?.area.trim() ? userLocation.area.trim() : null
    const cityName = userLocation?.city || "Indore"
    const fullAddress = userLocation?.address || userLocation?.formattedAddress || ""
    
    // Main location name: Show area or city
    const mainLocationName = useMemo(() => {
        let name = areaName || cityName || "Select Location"
        if (/^-?\d+(\.\d+)?$/.test(name.trim())) {
            return "Current Location"
        }
        // Truncate manually if it's too long, but CSS truncate should handle it
        return name
    }, [areaName, cityName])
    
    // Middle location: Show full address (base address) - Cleaned up
    const baseAddress = useMemo(() => {
        let addr = fullAddress || ""
        if (cityName) {
            addr = addr.replace(new RegExp(`,?\\s*${cityName}\\s*`, 'gi'), '').trim()
        }
        if (areaName && areaName.length > 3) {
            addr = addr.replace(new RegExp(`^${areaName},?\\s*`, 'i'), '').trim()
        }
        if (/^-?\d+\.\d+,\s*-?\\s*\d+\.\d+$/.test(fullAddress.trim()) || /^-?\d+\.\d+,\s*-?\\s*\d+\.\d+$/.test(addr.trim()) || !addr || addr === ",") {
            return "Pinpoint location"
        }
        return addr
    }, [fullAddress, cityName, areaName])
    
    // Bottom location: Show city
    const bottomCity = cityName

    const handleLocationClick = () => {
        // Open location selector overlay
        openLocationSelector()
    }

    // Check active routes - support both /user/* and /* paths
    const isDining = ENABLE_DINING && (location.pathname === "/food/user/dining" || location.pathname === "/food/dining")
    const isUnder250 = location.pathname === "/food/user/under-250" || location.pathname === "/food/under-250"
    const isProfile = location.pathname.startsWith("/food/user/profile") || location.pathname.startsWith("/food/profile")
    const isDelivery = !isDining && !isUnder250 && !isProfile && (location.pathname === "/food/user" || location.pathname === "/food" || (location.pathname.startsWith("/food/user") && !location.pathname.includes("/dining") && !location.pathname.includes("/under-250") && !location.pathname.includes("/profile")))
    const isBannerRoute =
        location.pathname === "/food/user" ||
        location.pathname === "/food" ||
        location.pathname === "/food/user/under-250" ||
        location.pathname === "/food/under-250"

    useEffect(() => {
        if (!isBannerRoute) {
            setHasScrolledPastBanner(true)
            return
        }

        const handleScroll = () => {
            const heroShell =
                document.querySelector('[data-home-hero-shell="true"]') ||
                document.querySelector('[data-banner-shell="true"]')
            const navElement = navRef.current

            if (!navElement) {
                return
            }

            // Desktop home has no hero shell in the DOM — keep a solid navbar.
            if (!heroShell) {
                setHasScrolledPastBanner(true)
                return
            }

            const heroRect = heroShell.getBoundingClientRect()
            const navHeight = navElement.getBoundingClientRect().height || 0
            setHasScrolledPastBanner(heroRect.bottom <= navHeight)
        }

        handleScroll()
        window.addEventListener("scroll", handleScroll, { passive: true })
        window.addEventListener("resize", handleScroll)

        return () => {
            window.removeEventListener("scroll", handleScroll)
            window.removeEventListener("resize", handleScroll)
        }
    }, [isBannerRoute])

    return (
        <nav
            ref={navRef}
            className={`hidden md:flex flex-col fixed top-0 left-0 right-0 z-50 border-b transition-all duration-300 ${
                (isBannerRoute && !hasScrolledPastBanner)
                ? "bg-transparent border-transparent shadow-none"
                : "bg-white/95 dark:bg-[#1a1a1a]/95 backdrop-blur-md border-border shadow-sm"
                }`}
        >
            {/* Top Row: Location - Search - Icons */}
            <div className={`w-full ${(isBannerRoute && !hasScrolledPastBanner) ? "border-b border-transparent" : "border-b border-gray-100 dark:border-gray-800"}`}>
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center justify-between h-16 md:gap-2 lg:gap-4">
                        {/* Left: Logo & Location */}
                        <div className="flex items-center md:gap-2 lg:gap-6 flex-shrink-0">
                            {/* Logo */}
                            {showLogo && (
                                <Link to="/food/user" className="flex items-center justify-center flex-shrink-0">
                                    <BusinessLogo
                                        className="h-10 w-auto md:h-10 lg:h-16 object-contain"
                                        fallback="logo"
                                    />
                                </Link>
                            )}

                            {/* Location Selector */}
                            <Button
                                variant="ghost"
                                onClick={handleLocationClick}
                                disabled={locationLoading}
                                className="h-auto px-0 py-0 hover:bg-transparent transition-colors flex-shrink-0"
                            >
                                {locationLoading ? (
                                    <span className="text-sm font-semibold text-foreground">
                                        Loading...
                                    </span>
                                ) : (
                                    <div className="flex flex-col items-start min-w-0 md:max-w-[130px] lg:max-w-[280px]">
                                        <div className="flex items-center gap-1.5 lg:gap-2 min-w-0">
                                            <FaLocationDot
                                                className="h-4 w-4 lg:h-5 lg:w-5 text-primary shrink-0"
                                                fill="currentColor"
                                            />
                                            <span className="text-sm lg:text-base font-semibold text-foreground truncate max-w-[100px] lg:max-w-[200px]">
                                                {mainLocationName}
                                            </span>
                                            <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" strokeWidth={2.5} />
                                        </div>
                                        {baseAddress && (
                                            <span className="hidden lg:block text-[11px] lg:text-xs font-medium text-muted-foreground truncate w-full">
                                                {baseAddress}
                                            </span>
                                        )}
                                        <span className="hidden lg:block text-[10px] font-medium text-muted-foreground uppercase tracking-wide leading-none">
                                            {bottomCity}
                                        </span>
                                    </div>
                                )}
                            </Button>
                        </div>                        {/* Center: Search Bar & Veg Mode */}
                        <div className="flex-1 max-w-3xl md:mx-2 lg:mx-4 flex items-center md:gap-2 lg:gap-4">
                            {/* Search Bar */}
                            <div className="relative flex-1">
                                <div className="relative bg-muted/60 dark:bg-[#2a2a2a] rounded-xl transition-all duration-300 focus-within:ring-2 focus-within:ring-primary/30 focus-within:bg-card border border-transparent focus-within:border-primary/20">
                                    <div className="flex items-center px-3 py-2">
                                        <Search className="h-4 w-4 text-gray-500 flex-shrink-0 mr-3" />
                                        <Input
                                            value={heroSearch}
                                            onChange={(e) => {
                                                const nextValue = e.target.value
                                                setHeroSearch(nextValue)
                                                setSearchValue(nextValue)
                                            }}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter" && heroSearch.trim()) {
                                                    navigate(`/food/search?q=${encodeURIComponent(heroSearch.trim())}`)
                                                }
                                            }}
                                            className="h-6 p-0 border-0 bg-transparent text-sm font-medium text-foreground placeholder:text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0"
                                            placeholder="Search for restaurants, food..."
                                        />
                                        {heroSearch && (
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-5 w-5 p-0 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full ml-1"
                                                onClick={() => setHeroSearch("")}
                                            >
                                                <span className="sr-only">Clear</span>
                                                <span aria-hidden="true">×</span>
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* VEG MODE Toggle - Moved here */}
                            <div className="flex items-center md:gap-1 lg:gap-2 flex-shrink-0">
                                <div className="hidden lg:flex flex-col items-end">
                                    <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300 leading-none">VEG</span>
                                    <span className="text-[8px] font-bold text-gray-500 dark:text-gray-400 leading-none">MODE</span>
                                </div>
                                <div className="flex lg:hidden flex-col items-end">
                                    <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300 leading-none">VEG</span>
                                </div>
                                <Switch
                                    checked={vegMode}
                                    onCheckedChange={setVegMode}
                                    className="data-[state=checked]:bg-primary data-[state=unchecked]:bg-muted h-5 w-9"
                                />
                            </div>
                        </div>

                        {/* Right: Wallet and Cart Icons */}
                        <div className="flex items-center md:gap-1 lg:gap-3 flex-shrink-0">
                            {/* Wallet Icon */}
                            <Link to="/food/user/wallet">
                                <Button
                                    variant="ghost"
                                    className="md:h-10 md:w-10 lg:h-14 lg:w-14 rounded-full p-0 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                                    title="Wallet"
                                >
                                    <Wallet className="!h-5 !w-5 lg:!h-6 lg:!w-6 text-gray-700 dark:text-gray-300" strokeWidth={2} />
                                </Button>
                            </Link>

                            {/* Cart Icon */}
                            <Link to="/food/user/cart">
                                <Button
                                    variant="ghost"
                                    className="relative md:h-10 md:w-10 lg:h-14 lg:w-14 rounded-full p-0 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                                    title="Cart"
                                >
                                    <ShoppingCart className="!h-5 !w-5 lg:!h-6 lg:!w-6 text-gray-700 dark:text-gray-300" strokeWidth={2} />
                                    {cartCount > 0 && (
                                        <span className="absolute -top-1 -right-1 w-6 h-6 bg-red-500 rounded-full flex items-center justify-center ring-2 ring-white dark:ring-gray-800 md:scale-75 lg:scale-100 origin-top-right">
                                            <span className="text-xs font-bold text-white">{cartCount > 99 ? "99+" : cartCount}</span>
                                        </span>
                                    )}
                                </Button>
                            </Link>
                        </div>
                    </div>
                </div>
            </div>

            {/* Bottom Row: Navigation Tabs & Veg Mode */}
            <div className={`w-full pb-3 ${(isBannerRoute && !hasScrolledPastBanner) ? "bg-transparent !bg-transparent" : "bg-white dark:bg-[#1a1a1a]"}`}>
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center justify-center h-12">
                        {/* Navigation Tabs - Centered with spacing */}
                        <div className="flex items-center justify-center gap-4 sm:gap-8 lg:gap-12 xl:gap-16 flex-wrap px-2">
                            {/* Delivery Tab */}
                            <Link
                                to="/food/user"
                                className={`food-landing-nav-tab flex flex-col items-center gap-1 px-2 py-1 relative ${isDelivery ? "food-landing-nav-tab--active" : ""}`}
                            >
                                <span>Delivery</span>
                                {isDelivery && (
                                    <motion.div
                                        layoutId="navIndicator"
                                        className="absolute -bottom-3 left-0 right-0 h-0.5 bg-primary rounded-full"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        transition={{ duration: 0.3 }}
                                    />
                                )}
                            </Link>

                            {/* Under 250 Tab */}
                            <Link
                                to="/food/user/under-250"
                                className={`food-landing-nav-tab flex flex-col items-center gap-1 px-2 py-1 relative ${isUnder250 ? "food-landing-nav-tab--active" : ""}`}
                            >
                                <span className="whitespace-nowrap">Under ₹{under250PriceLimit}</span>
                                {isUnder250 && (
                                    <motion.div
                                        layoutId="navIndicator"
                                        className="absolute -bottom-3 left-0 right-0 h-0.5 bg-primary rounded-full"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        transition={{ duration: 0.3 }}
                                    />
                                )}
                            </Link>

                            {/* Dining Tab — temporarily hidden via ENABLE_DINING */}
                            {ENABLE_DINING ? (
                                <Link
                                    to="/food/user/dining"
                                    className={`food-landing-nav-tab flex flex-col items-center gap-1 px-2 py-1 relative ${isDining ? "food-landing-nav-tab--active" : ""}`}
                                >
                                    <span>Dining</span>
                                    {isDining && (
                                        <motion.div
                                            layoutId="navIndicator"
                                            className="absolute -bottom-3 left-0 right-0 h-0.5 bg-primary rounded-full"
                                            initial={{ opacity: 0 }}
                                            animate={{ opacity: 1 }}
                                            transition={{ duration: 0.3 }}
                                        />
                                    )}
                                </Link>
                            ) : null}

                            {/* Profile Tab */}
                            <Link
                                to="/food/user/profile?service=food"
                                className={`food-landing-nav-tab flex flex-col items-center gap-1 px-2 py-1 relative ${isProfile ? "food-landing-nav-tab--active" : ""}`}
                            >
                                <span>Profile</span>
                                {isProfile && (
                                    <motion.div
                                        layoutId="navIndicator"
                                        className="absolute -bottom-3 left-0 right-0 h-0.5 bg-primary rounded-full"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        transition={{ duration: 0.3 }}
                                    />
                                )}
                            </Link>
                        </div>
                    </div>
                </div>
            </div>
        </nav>
    )
}



