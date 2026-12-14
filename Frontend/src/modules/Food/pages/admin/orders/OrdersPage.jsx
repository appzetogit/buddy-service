import { useState, useEffect, useRef, useCallback, useMemo } from "react"
import { useSearchParams, useNavigate } from "react-router-dom"
import io from "socket.io-client"
import { FileText, Calendar, Package, ArrowLeft, CheckCircle, XCircle, Truck, IndianRupee } from "lucide-react"
import { adminAPI } from "@food/api"
import { API_BASE_URL } from "@food/api/config"
import { toast } from "sonner"
import OrdersTopbar from "@food/components/admin/orders/OrdersTopbar"
import OrdersTable from "@food/components/admin/orders/OrdersTable"
import FilterPanel from "@food/components/admin/orders/FilterPanel"
import ViewOrderDialog from "@food/components/admin/orders/ViewOrderDialog"
import SettingsDialog from "@food/components/admin/orders/SettingsDialog"
import RefundModal from "@food/components/admin/orders/RefundModal"
import ReassignDriverModal from "@food/components/admin/orders/ReassignDriverModal"
import { useOrdersManagement } from "@food/components/admin/orders/useOrdersManagement"
import { Loader2 } from "lucide-react"
import { OrdersDashboardSkeleton } from "@food/components/ui/loading-skeletons"
import { useDelayedLoading } from "@food/hooks/useDelayedLoading"
const alertSound = "/alert.mp3"
const originalSound = "/original.mp3"
const debugLog = (...args) => {}
const debugWarn = (...args) => {}
const debugError = (...args) => {}


// Status configuration with titles, colors, and icons
const statusConfig = {
  "all": { title: "All Orders", color: "emerald", icon: FileText },
  "scheduled": { title: "Scheduled Orders", color: "blue", icon: Calendar },
  "pending": { title: "Pending Orders", color: "amber", icon: Package },
  "accepted": { title: "Accepted Orders", color: "green", icon: Package },
  "processing": { title: "Processing Orders", color: "orange", icon: Package },
  "delayed": { title: "Delayed (kitchen late)", color: "red", icon: Package },
  "food-on-the-way": { title: "Food On The Way Orders", color: "amber", icon: Package },
  "delivered": { title: "Delivered Orders", color: "emerald", icon: Package },
  "canceled": { title: "Canceled Orders", color: "rose", icon: Package },
  "restaurant-cancelled": { title: "Restaurant Cancelled Orders", color: "red", icon: Package },
  "payment-failed": { title: "Payment Failed Orders", color: "red", icon: Package },
  "refunded": { title: "Refunded Orders", color: "sky", icon: Package },
  "offline-payments": { title: "Offline Payments", color: "slate", icon: Package },
}

const ORDERS_PAGE_LIMIT = 30

const EMPTY_ORDER_STATS = {
  total: 0,
  delivered: 0,
  cancelled: 0,
  inProgress: 0,
  totalSpent: 0,
}

export default function OrdersPage({ statusKey = "all" }) {
  const config = statusConfig[statusKey] || statusConfig["all"]
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const userIdFromUrl = searchParams.get("userId")
  const deliveryPartnerIdFromUrl = searchParams.get("deliveryPartnerId")
  const orderIdFromUrl = searchParams.get("orderId")
  const [orders, setOrders] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [currentPage, setCurrentPage] = useState(1)
  const [paginationMeta, setPaginationMeta] = useState({
    total: 0,
    totalPages: 0,
    page: 1,
    limit: ORDERS_PAGE_LIMIT,
  })
  const [orderStats, setOrderStats] = useState({ ...EMPTY_ORDER_STATS })
  const [processingRefund, setProcessingRefund] = useState(null)
  const [processingActionOrderId, setProcessingActionOrderId] = useState(null)
  const [refundModalOpen, setRefundModalOpen] = useState(false)
  const [selectedOrderForRefund, setSelectedOrderForRefund] = useState(null)
  const [reassignModalOpen, setReassignModalOpen] = useState(false)
  const [selectedOrderForReassign, setSelectedOrderForReassign] = useState(null)
  const showLoadingSkeleton = useDelayedLoading(isLoading, { delay: 120, minDuration: 360 })
  const currentPageRef = useRef(1)
  const fallbackAudioRef = useRef(null)
  const notificationAudioRef = useRef(null)
  const audioContextRef = useRef(null)
  const audioUnlockedRef = useRef(false)
  const socketRef = useRef(null)
  const recentRealtimeOrderRef = useRef(new Map())
  const activeOrderAlertRef = useRef(null)
  const alertLoopTimerRef = useRef(null)
  const alertLoopStartedAtRef = useRef(0)
  const ALERT_LOOP_INTERVAL_MS = 4500
  const ALERT_LOOP_MAX_MS = 120000

  useEffect(() => {
    currentPageRef.current = currentPage
  }, [currentPage])

  const resolveAudioSource = useCallback((source, cacheKey = "admin-alert") => {
    if (!source) return source
    if (!import.meta.env.DEV) return source
    const separator = source.includes("?") ? "&" : "?"
    return `${source}${separator}devcache=${cacheKey}`
  }, [])

  const playDeliveryStyleBuzz = useCallback(async () => {
    const selectedSound = localStorage.getItem("delivery_alert_sound") || "zomato_tone"
    const soundFile = selectedSound === "original"
      ? resolveAudioSource(originalSound, "admin-original")
      : resolveAudioSource(alertSound, "admin-alert")

    try {
      if (!notificationAudioRef.current) {
        notificationAudioRef.current = new Audio(soundFile)
        notificationAudioRef.current.preload = "auto"
        notificationAudioRef.current.volume = 1
      } else if (!notificationAudioRef.current.src.includes(soundFile.split("/").pop())) {
        notificationAudioRef.current.pause()
        notificationAudioRef.current.src = soundFile
        notificationAudioRef.current.load()
      }

      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate([200, 100, 200, 100, 300])
      }

      notificationAudioRef.current.muted = false
      notificationAudioRef.current.volume = 1
      notificationAudioRef.current.currentTime = 0
      await notificationAudioRef.current.play()
      return true
    } catch (_) {
      return false
    }
  }, [resolveAudioSource])

  const playDefaultRing = useCallback(() => {
    playDeliveryStyleBuzz().then((played) => {
      if (played) return

      try {
        if (!fallbackAudioRef.current) {
          fallbackAudioRef.current = new Audio(alertSound)
          fallbackAudioRef.current.preload = "auto"
          fallbackAudioRef.current.volume = 1
        }

        fallbackAudioRef.current.muted = false
        fallbackAudioRef.current.volume = 1
        fallbackAudioRef.current.currentTime = 0
        fallbackAudioRef.current.play().catch(() => {})
      } catch (_) {}

      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (AudioCtx) {
        if (!audioContextRef.current) {
          audioContextRef.current = new AudioCtx()
        }
        const ctx = audioContextRef.current
        const playWithContext = async () => {
          if (ctx.state === "suspended") {
            await ctx.resume()
          }

          const beep = (startAt, frequency = 880, duration = 0.2) => {
            const osc = ctx.createOscillator()
            const gain = ctx.createGain()
            osc.type = "sine"
            osc.frequency.value = frequency
            gain.gain.value = 0.0001
            osc.connect(gain)
            gain.connect(ctx.destination)

            const start = ctx.currentTime + startAt
            osc.start(start)
            gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02)
            gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
            osc.stop(start + duration + 0.02)
          }

          beep(0, 880, 0.2)
          beep(0.26, 880, 0.2)
          beep(0.52, 988, 0.26)

          setTimeout(() => {
            if (ctx.state === "running") {
              ctx.suspend().catch(() => {})
            }
          }, 1200)
        }
        playWithContext().catch(async () => {
          if (fallbackAudioRef.current) {
            fallbackAudioRef.current.currentTime = 0
            await fallbackAudioRef.current.play()
          }
        })
        return
      }
    }).catch((error) => {
      debugWarn("Ring sound could not be played:", error)
    })
  }, [playDeliveryStyleBuzz])

  const stopAlertLoop = useCallback(() => {
    if (alertLoopTimerRef.current) {
      clearInterval(alertLoopTimerRef.current)
      alertLoopTimerRef.current = null
    }
    alertLoopStartedAtRef.current = 0
  }, [])

  const startAlertLoop = useCallback(() => {
    stopAlertLoop()
    alertLoopStartedAtRef.current = Date.now()

    alertLoopTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - alertLoopStartedAtRef.current
      if (elapsed >= ALERT_LOOP_MAX_MS || !activeOrderAlertRef.current) {
        stopAlertLoop()
        return
      }

      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        playDefaultRing()
      }
    }, ALERT_LOOP_INTERVAL_MS)
  }, [playDefaultRing, stopAlertLoop])

  const showBrowserNotification = useCallback(async (title, body, tag) => {
    if (typeof window === "undefined" || typeof Notification === "undefined") return
    if (Notification.permission !== "granted") return

    try {
      const options = {
        body,
        tag: tag || undefined,
        renotify: true,
        requireInteraction: true,
        silent: false,
        vibrate: [200, 100, 200, 100, 300],
        icon: "/favicon.ico",
        data: { targetUrl: "/admin/orders/all" },
      }

      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.getRegistration()
        if (registration) {
          await registration.showNotification(title, options)
          return
        }
      }

      const notification = new Notification(title, options)
      notification.onclick = () => {
        window.focus()
        notification.close()
      }
    } catch (_) {}
  }, [])

  // Unlock audio on first user gesture so rings can play reliably later
  useEffect(() => {
    const unlockAudio = async () => {
      if (audioUnlockedRef.current) return

      try {
        if (!fallbackAudioRef.current) {
          fallbackAudioRef.current = new Audio(alertSound)
          fallbackAudioRef.current.preload = "auto"
          fallbackAudioRef.current.volume = 1
        }

        // Prime media element playback permission
        fallbackAudioRef.current.muted = true
        await fallbackAudioRef.current.play()
        fallbackAudioRef.current.pause()
        fallbackAudioRef.current.currentTime = 0
        fallbackAudioRef.current.muted = false

        if (!notificationAudioRef.current) {
          const selectedSound = localStorage.getItem("delivery_alert_sound") || "zomato_tone"
          const soundFile = selectedSound === "original"
            ? resolveAudioSource(originalSound, "admin-original")
            : resolveAudioSource(alertSound, "admin-alert")
          notificationAudioRef.current = new Audio(soundFile)
          notificationAudioRef.current.preload = "auto"
          notificationAudioRef.current.volume = 1
        }
        notificationAudioRef.current.muted = true
        await notificationAudioRef.current.play()
        notificationAudioRef.current.pause()
        notificationAudioRef.current.currentTime = 0
        notificationAudioRef.current.muted = false

        // Prime WebAudio permission
        const AudioCtx = window.AudioContext || window.webkitAudioContext
        if (AudioCtx && !audioContextRef.current) {
          audioContextRef.current = new AudioCtx()
        }
        if (audioContextRef.current?.state === "suspended") {
          await audioContextRef.current.resume()
        }
        if (audioContextRef.current?.state === "running") {
          await audioContextRef.current.suspend()
        }

        audioUnlockedRef.current = true
      } catch {
        // Ignore unlock errors; we'll retry on next gesture implicitly
      }
    }

    window.addEventListener("pointerdown", unlockAudio, { passive: true })
    window.addEventListener("keydown", unlockAudio)
    window.addEventListener("touchstart", unlockAudio, { passive: true })
    document.addEventListener("click", unlockAudio, { passive: true })
    document.addEventListener("touchstart", unlockAudio, { passive: true })

    return () => {
      window.removeEventListener("pointerdown", unlockAudio)
      window.removeEventListener("keydown", unlockAudio)
      window.removeEventListener("touchstart", unlockAudio)
      document.removeEventListener("click", unlockAudio)
      document.removeEventListener("touchstart", unlockAudio)
    }
  }, [])

  useEffect(() => {
    return () => {
      stopAlertLoop()
      if (audioContextRef.current && audioContextRef.current.state !== "closed") {
        audioContextRef.current.close().catch(() => {})
      }
      if (notificationAudioRef.current) {
        notificationAudioRef.current.pause()
        notificationAudioRef.current = null
      }
    }
  }, [stopAlertLoop])

  useEffect(() => {
    if (statusKey !== "all") return
    if (typeof window === "undefined" || typeof Notification === "undefined") return
    if (Notification.permission === "default") {
      Notification.requestPermission().catch(() => {})
    }
  }, [statusKey])

  const fetchOrders = useCallback(async (options = {}) => {
    const { silent = false, page = currentPageRef.current } = options
    const safePage = Math.max(1, Number(page) || 1)

    try {
      if (!silent) setIsLoading(true)
      const params = {
        page: safePage,
        limit: ORDERS_PAGE_LIMIT,
        // "delayed" is a server-side filter (accepted, not ready, past the restaurant's prep time), not a status.
        ...(statusKey === "delayed" ? { delayed: "true" } : {}),
        status:
          statusKey === "all" || statusKey === "delayed"
            ? undefined
            : statusKey === "restaurant-cancelled"
              ? "cancelled"
              : statusKey,
        cancelledBy: statusKey === "restaurant-cancelled" ? "restaurant" : undefined,
        ...(userIdFromUrl ? { userId: userIdFromUrl } : {}),
        ...(deliveryPartnerIdFromUrl
          ? { deliveryPartnerId: deliveryPartnerIdFromUrl }
          : {}),
      }

      const response = await adminAPI.getOrders(params)
      const payload = response?.data?.data ?? response?.data ?? {}

      const rawOrders =
        payload?.orders ??
        payload?.docs ??
        (Array.isArray(payload?.data) ? payload.data : null) ??
        (Array.isArray(payload) ? payload : null)
      const nextOrders = Array.isArray(rawOrders) ? rawOrders : []

      const pagination =
        payload?.pagination ??
        payload?.meta ??
        response?.data?.pagination ??
        {}

      const total = Number(pagination.total ?? nextOrders.length) || 0
      const limit = Number(pagination.limit ?? ORDERS_PAGE_LIMIT) || ORDERS_PAGE_LIMIT
      const totalPages =
        Number(pagination.totalPages) ||
        (total > 0 ? Math.ceil(total / limit) : 0)
      const resolvedPage = Number(pagination.page) || safePage

      if (response.data?.success) {
        setOrders(nextOrders)
        setPaginationMeta({
          total,
          totalPages,
          page: resolvedPage,
          limit,
        })
        if (payload?.stats) {
          setOrderStats({
            total: Number(payload.stats.total || 0),
            delivered: Number(payload.stats.delivered || 0),
            cancelled: Number(payload.stats.cancelled || 0),
            inProgress: Number(payload.stats.inProgress || 0),
            totalSpent: Number(payload.stats.totalSpent || 0),
          })
        } else {
          setOrderStats({ ...EMPTY_ORDER_STATS, total })
        }
        if (resolvedPage !== currentPageRef.current) {
          setCurrentPage(resolvedPage)
        }
      } else {
        debugError("Failed to fetch orders:", response.data)
        if (!silent) toast.error("Failed to fetch orders")
        setOrders([])
        setOrderStats({ ...EMPTY_ORDER_STATS })
        setPaginationMeta({
          total: 0,
          totalPages: 0,
          page: 1,
          limit: ORDERS_PAGE_LIMIT,
        })
      }
    } catch (error) {
      debugError("Error fetching orders:", error)
      if (!silent) {
        toast.error(error.response?.data?.message || "Failed to fetch orders")
      }
      setOrders([])
      setOrderStats({ ...EMPTY_ORDER_STATS })
      setPaginationMeta({
        total: 0,
        totalPages: 0,
        page: 1,
        limit: ORDERS_PAGE_LIMIT,
      })
    } finally {
      if (!silent) setIsLoading(false)
    }
  }, [statusKey, userIdFromUrl, deliveryPartnerIdFromUrl])

  const normalizedOrders = useMemo(() => {
    const safeOrders = Array.isArray(orders) ? orders : []

    return safeOrders.filter(Boolean).map((order) => {
      const createdAtRaw = order.createdAt || order.created_at || order.orderDate || null
      const createdAtCandidate = createdAtRaw ? new Date(createdAtRaw) : null
      const createdAt =
        createdAtCandidate && !Number.isNaN(createdAtCandidate.getTime())
          ? createdAtCandidate
          : null
      const date = createdAt
        ? createdAt.toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          }).toUpperCase()
        : ""
      const time = createdAt
        ? createdAt.toLocaleTimeString("en-US", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
          }).toUpperCase()
        : ""

      const pricing = order.pricing || {}
      const subtotal = Number(pricing.subtotal || 0)
      const deliveryFee = Number(pricing.deliveryFee || 0)
      const platformFee = Number(pricing.platformFee || 0)
      const packagingFee = Number(pricing.packagingFee || 0)
      const taxAmount = Number(pricing.tax || 0)
      const discountAmount = Number(pricing.discount || 0)
      const computedTotal = subtotal + deliveryFee + platformFee + packagingFee + taxAmount - discountAmount
      const totalAmount = Number(
        pricing.total != null ? pricing.total : computedTotal
      )

      const paymentMethod = order.payment?.method || order.paymentMethod || order.payment?.paymentMethod || ""
      let paymentType = order.paymentType
      if (!paymentType) {
        if (paymentMethod === "cash" || paymentMethod === "cod" || paymentMethod === "cash on delivery") paymentType = "Cash on Delivery"
        else if (paymentMethod === "wallet") paymentType = "Wallet"
        else if (paymentMethod) paymentType = "Online"
        else paymentType = "N/A"
      }

      const backendStatus = String(order.orderStatus || "").toLowerCase()
      const method = String(paymentMethod).toLowerCase();
      const hasRazorpayId = !!(order.payment?.razorpay_payment_id || order.payment?.razorpayPaymentId);
      const isQrPayment = method === "razorpay_qr" || method === "qr" || (method === "cod" && hasRazorpayId) || (method === "cash" && hasRazorpayId);
      
      let paymentStatus = order.paymentStatus
      const paymentStatusRaw = order.payment?.status || ""
      if (!paymentStatus) {
        const s = String(paymentStatusRaw || "").toLowerCase()
        if (s === "refunded") paymentStatus = "Refunded"
        else if (s === "paid" || s === "authorized" || s === "captured" || s === "settled" || isQrPayment) paymentStatus = "Paid"
        else if (s === "failed") paymentStatus = "Failed"
        else if (backendStatus === "delivered" && (method === "cash" || method === "cod" || method === "cash on delivery")) paymentStatus = "Paid"
        else paymentStatus = "Pending"
      }

      // Method detail for COD orders as requested by user
      let paymentMethodDetail = "COD"
      if (isQrPayment) {
        paymentMethodDetail = "COD/QR"
      } else if (method === "wallet") {
        paymentMethodDetail = "Wallet"
      } else if (method !== "cash" && method !== "cod" && method !== "cash on delivery" && method !== "") {
        paymentMethodDetail = "Online"
      }


      let displayStatus = order.orderStatus
      if (!backendStatus || backendStatus === "created" || backendStatus === "confirmed") {
        displayStatus = "Pending"
      } else if (backendStatus === "preparing" || backendStatus === "ready_for_pickup") {
        displayStatus = "Processing"
      } else if (backendStatus === "picked_up") {
        displayStatus = "Food On The Way"
      } else if (backendStatus === "delivered") {
        displayStatus = "Delivered"
      } else if (backendStatus === "cancelled_by_restaurant") {
        displayStatus = "Cancelled by Restaurant"
      } else if (backendStatus === "rejected_by_restaurant") {
        displayStatus = "Rejected by Restaurant"
      } else if (backendStatus === "cancelled_by_user") {
        displayStatus = "Cancelled by User"
      } else if (backendStatus === "cancelled_by_admin") {
        displayStatus = "Cancelled by Admin"
      }

      const dp = order.dispatch?.deliveryPartnerId
      const deliveryPartnerName =
        order.deliveryPartnerName ||
        dp?.name ||
        ""
      const deliveryPartnerPhone =
        order.deliveryPartnerPhone ||
        dp?.phone ||
        ""

      const items = Array.isArray(order.items)
        ? order.items.map((item) => ({
            ...item,
            quantity: item.quantity || 1,
            name: item.name || item.foodName || item.title || "Item",
            price: item.price || 0,
            restaurantId: item.restaurantId,
            variantName: item.variantName,
            isVeg: item.isVeg,
            notes: item.notes,
            image: item.image,
          }))
        : []

      const customerName = order.customerName || order.userId?.name || "N/A"
      const customerPhone = order.customerPhone || order.userId?.phone || "N/A"
      const customerEmail = order.customerEmail || order.userId?.email || ""
      const restaurant =
        order.isMultiRestaurant || (Array.isArray(order.pickups) && order.pickups.length > 1)
          ? `Multiple Restaurants (${order.pickups?.length || 0})`
          : order.restaurant ||
            order.restaurantName ||
            order.restaurantId?.restaurantName ||
            ""

      return {
        ...order,
        id: order._id || order.id,
        orderId: order.orderId || order.id,
        date,
        time,
        customerName,
        customerPhone,
        customerEmail,
        restaurant,
        items,
        subtotal,
        totalItemAmount: subtotal,
        couponDiscount: discountAmount,
        itemDiscount: 0,
        deliveryCharge: deliveryFee,
        packagingFee: Number(pricing.packagingFee || 0),
        vatTax: taxAmount,
        platformFee,
        totalAmount,
        paymentType,
        paymentStatus,
        paymentMethodDetail,
        orderStatus: displayStatus,
        prepDueAt: order.prepDueAt || null,
        prepReadyAt: order.prepReadyAt || null,
        prepMinutes: order.prepMinutes ?? null,
        deliveryPartnerName,
        deliveryPartnerPhone,
        deliveryPartnerId: dp?._id || dp || order.dispatch?.deliveryPartnerId,
        deliveryType: order.deliveryType || "Home Delivery",
        orderOtp: order.deliveryOtp,
        address: order.address || order.customerAddress || order.deliveryAddress,
        refundStatus: order.payment?.refund?.status || (order.payment?.status === 'refunded' ? 'processed' : null)
      }
    })
  }, [orders])

  useEffect(() => {
    setCurrentPage(1)
    currentPageRef.current = 1
    fetchOrders({ silent: false, page: 1 })
  }, [statusKey, fetchOrders])

  const handlePageChange = useCallback((page) => {
    const nextPage = Math.max(1, Number(page) || 1)
    if (nextPage === currentPageRef.current) return
    currentPageRef.current = nextPage
    setCurrentPage(nextPage)
    fetchOrders({ silent: true, page: nextPage })
  }, [fetchOrders])

  const {
    searchQuery,
    setSearchQuery,
    isFilterOpen,
    setIsFilterOpen,
    isSettingsOpen,
    setIsSettingsOpen,
    isViewOrderOpen,
    setIsViewOrderOpen,
    selectedOrder,
    filters,
    setFilters,
    visibleColumns,
    filteredOrders,
    count,
    activeFiltersCount,
    restaurants,
    handleApplyFilters,
    handleResetFilters,
    handleExport,
    handleViewOrder,
    handlePrintOrder,
    toggleColumn,
    resetColumns,
  } = useOrdersManagement(normalizedOrders, statusKey, config.title)

  // Local search/filters → client-side pagination.
  // No local filters → server-side pagination.
  const hasClientFilters = Boolean(searchQuery.trim()) || activeFiltersCount > 0

  const formatMoney = (amount) =>
    `₹${Number(amount || 0).toLocaleString("en-IN", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`

  useEffect(() => {
    if (statusKey !== "all") return undefined

    const backendUrl = API_BASE_URL.replace(/\/api\/?$/, "")
    // Backend disconnected - do not open Socket.IO (new backend in progress)
    if (!API_BASE_URL || !backendUrl || !backendUrl.startsWith("http")) {
      return undefined
    }

    const socket = io(backendUrl, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
    })
    socketRef.current = socket

    const handleIncomingRealtimeOrder = (payload = {}) => {
      const orderId = payload?.orderId || payload?.orderMongoId || ""
      if (!orderId) {
        activeOrderAlertRef.current = payload || { orderId: "socket-new-order" }
        playDefaultRing()
        startAlertLoop()
        toast.info("New order received")
        showBrowserNotification(
          "New order received",
          "A new order arrived",
          `admin-order-socket-${Date.now()}`,
        )
        fetchOrders({ silent: true, page: currentPageRef.current })
        return
      }

      const now = Date.now()
      const lastHandledAt = recentRealtimeOrderRef.current.get(orderId) || 0
      if (now - lastHandledAt < 8000) return
      recentRealtimeOrderRef.current.set(orderId, now)

      const title = "New order received"
      const body = payload?.restaurantName
        ? `${payload.restaurantName} • ${orderId}`
        : `Order ${orderId}`

      activeOrderAlertRef.current = payload || { orderId }
      playDefaultRing()
      startAlertLoop()
      toast.info(title, { description: body })
      showBrowserNotification(title, body, `admin-order-${orderId}`)
      fetchOrders({ silent: true, page: currentPageRef.current })
    }

    socket.on("connect", () => {
      socket.emit("join-admin-orders")
    })
    socket.on("admin_new_order", handleIncomingRealtimeOrder)
    socket.on("play_notification_sound", handleIncomingRealtimeOrder)

    return () => {
      socket.off("admin_new_order", handleIncomingRealtimeOrder)
      socket.off("play_notification_sound", handleIncomingRealtimeOrder)
      socket.disconnect()
      socketRef.current = null
    }
  }, [statusKey, fetchOrders, playDefaultRing, showBrowserNotification, startAlertLoop])

  useEffect(() => {
    const onVisibilityChange = () => {
      if (typeof document === "undefined") return
      if (document.visibilityState !== "hidden") return
      if (!activeOrderAlertRef.current) return

      playDefaultRing()
      showBrowserNotification(
        "New order received",
        "A new order arrived",
        `admin-order-hidden-${Date.now()}`,
      )
    }

    document.addEventListener("visibilitychange", onVisibilityChange)
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }, [playDefaultRing, showBrowserNotification])

  useEffect(() => {
    if (orderIdFromUrl && normalizedOrders.length > 0) {
      const order = normalizedOrders.find(o => o.id === orderIdFromUrl || o._id === orderIdFromUrl || o.orderId === orderIdFromUrl)
      if (order) {
        handleViewOrder(order)
      }
    }
  }, [orderIdFromUrl, normalizedOrders, handleViewOrder])

  const handleCancelOrder = async (order) => {
    const orderIdToUse = order.id || order._id || order.orderId
    if (!orderIdToUse) {
      toast.error("Order ID not found")
      return
    }

    const reason = prompt(
      `Enter cancellation reason for order ${order.orderId}:`,
      "Order cancelled by admin",
    )

    if (reason === null) return

    const shouldCancel = confirm(
      `Cancel order ${order.orderId}?\n\nThe customer, restaurant, and assigned driver (if any) will be notified.`,
    )

    if (!shouldCancel) return

    try {
      setProcessingActionOrderId(order.id || order.orderId)
      const response = await adminAPI.cancelOrder(orderIdToUse, { reason })
      if (response.data?.success) {
        toast.success(response.data?.message || `Order ${order.orderId} cancelled`)
        await fetchOrders({ silent: true, page: currentPageRef.current })
      } else {
        toast.error(response.data?.message || "Failed to cancel order")
      }
    } catch (error) {
      debugError("Error cancelling order:", error)
      toast.error(error.response?.data?.message || "Failed to cancel order")
    } finally {
      setProcessingActionOrderId(null)
    }
  }

  const handleDeleteOrder = async (order) => {
    if (!window.confirm(`Delete order ${order.orderId} from the admin list? Payments and reports keep it.`)) return

    try {
      setProcessingActionOrderId(order.id || order.orderId)
      await adminAPI.deleteOrder(order.id || order._id)
      toast.success(`Order ${order.orderId} deleted`)
      await fetchOrders({ silent: true, page: currentPageRef.current })
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not delete the order")
    } finally {
      setProcessingActionOrderId(null)
    }
  }

  const handleReassignDriver = (order) => {
    const status = String(order?.orderStatus || order?.status || "").toLowerCase()
    if (
      status.includes("rejected by restaurant") ||
      status.includes("cancelled by restaurant") ||
      status === "rejected_by_restaurant" ||
      status === "cancelled_by_restaurant"
    ) {
      toast.error("Cannot reassign driver for restaurant-rejected orders")
      return
    }
    setSelectedOrderForReassign(order)
    setReassignModalOpen(true)
  }

  const handleReassignConfirm = async (deliveryPartnerId) => {
    const order = selectedOrderForReassign
    if (!order) return

    const orderIdToUse = order.id || order._id || order.orderId
    if (!orderIdToUse) {
      toast.error("Order ID not found")
      return
    }

    try {
      setProcessingActionOrderId(order.id || order.orderId)
      const response = await adminAPI.assignDeliveryPartner(orderIdToUse, deliveryPartnerId)
      if (response.data?.success) {
        toast.success(response.data?.message || `Driver reassigned for order ${order.orderId}`)
        setReassignModalOpen(false)
        setSelectedOrderForReassign(null)
        await fetchOrders({ silent: true, page: currentPageRef.current })
      } else {
        toast.error(response.data?.message || "Failed to reassign driver")
      }
    } catch (error) {
      debugError("Error reassigning driver:", error)
      toast.error(error.response?.data?.message || "Failed to reassign driver")
    } finally {
      setProcessingActionOrderId(null)
    }
  }

  // Handle refund button click - show modal for wallet payments, confirm dialog for others
  const handleRefund = (order) => {
    const isWalletPayment = order.paymentType === "Wallet" || order.payment?.method === "wallet";
    
    if (isWalletPayment) {
      // Show modal for wallet refunds
      setSelectedOrderForRefund(order)
      setRefundModalOpen(true)
    } else {
      // For non-wallet payments, use the old confirm dialog flow
      const confirmMessage = `Are you sure you want to process refund for order ${order.orderId}?\n\nThis will initiate a Razorpay refund to the customer's original payment method.`;
      
      if (!confirm(confirmMessage)) {
        return
      }
      
      processRefund(order, null) // null amount means use default
    }
  }

  // Process refund with amount
  const processRefund = async (order, refundAmount = null) => {
    // Try using MongoDB _id first (more reliable for route matching), then fallback to orderId string
    // Backend accepts either MongoDB ObjectId (24 chars) or orderId string
    // Using MongoDB _id is more reliable for route matching (no dashes/special chars)
    const orderIdToUse = order.id || order._id || order.orderId
    
    if (!orderIdToUse) {
      debugError('? No orderId found in order object:', order)
      toast.error('Order ID not found. Please refresh the page and try again.')
      return
    }
    
    debugLog('?? Order details for refund:', {
      orderIdString: order.orderId,
      mongoId: order.id,
      orderIdToUse,
      willUse: order.orderId ? 'orderId string' : 'MongoDB _id',
      refundAmount
    })

    try {
      setProcessingRefund(orderIdToUse)
      
      debugLog('?? Processing refund for order:', {
        orderId: order.orderId,
        id: order.id,
        _id: order._id,
        orderIdToUse,
        refundAmount,
        url: `/api/admin/orders/${orderIdToUse}/refund`
      })
      
      // Include refundAmount in request body if provided (ensure it's a number)
      const requestData = refundAmount !== null ? { refundAmount: parseFloat(refundAmount) } : {}
      debugLog('?? Request data being sent:', requestData)
      const response = await adminAPI.processRefund(orderIdToUse, requestData)
      
      if (response.data?.success) {
        const isWalletPayment = order.paymentType === "Wallet" || order.payment?.method === "wallet";
        toast.success(response.data?.message || (isWalletPayment 
          ? `Wallet refund of \u20B9${refundAmount || order.totalAmount} processed successfully for order ${order.orderId}`
          : `Refund initiated successfully for order ${order.orderId}`))
        // Update the order in the local state immediately to show "Refunded" status
        setOrders(prevOrders => 
          prevOrders.map(o => 
            (o.id === order.id || o.orderId === order.orderId)
              ? { ...o, refundStatus: 'processed' } // Wallet refunds are instant, so mark as processed
              : o
          )
        )
        // Refresh the orders list to get updated data
        await fetchOrders({ silent: true, page: currentPageRef.current })
      } else {
        toast.error(response.data?.message || "Failed to process refund")
      }
    } catch (error) {
      debugError("? Error processing refund:", error)
      
      // Log full error details for debugging
      const errorDetails = {
        message: error.message,
        status: error.response?.status,
        statusText: error.response?.statusText,
        data: error.response?.data,
        url: error.config?.url,
        baseURL: error.config?.baseURL,
        fullURL: error.config?.baseURL + error.config?.url,
        orderId: orderIdToUse,
        refundAmount: refundAmount,
        order: {
          id: order.id,
          orderId: order.orderId,
          _id: order._id
        },
        stack: error.stack
      }
      debugError("? Error details:", JSON.stringify(errorDetails, null, 2))
      
      // Show more specific error message
      let errorMessage = "Failed to process refund"
      
      if (error.response) {
        // Server responded with error
        if (error.response.status === 404) {
          errorMessage = `Order not found (ID: ${orderIdToUse}). Please check if the order exists.`
        } else if (error.response.status === 400) {
          errorMessage = error.response.data?.message || "Invalid request. Please check the refund amount."
        } else if (error.response.status === 500) {
          errorMessage = error.response.data?.message || "Server error. Please try again later."
        } else if (error.response.data?.message) {
          errorMessage = error.response.data.message
        } else {
          errorMessage = `Error ${error.response.status}: ${error.response.statusText || "Unknown error"}`
        }
      } else if (error.request) {
        // Request was made but no response received
        errorMessage = "Network error. Please check your internet connection and try again."
      } else {
        // Error in setting up the request
        errorMessage = error.message || "Failed to process refund"
      }
      
      debugError("? Final error message:", errorMessage)
      toast.error(errorMessage)
    } finally {
      setProcessingRefund(null)
      setRefundModalOpen(false)
      setSelectedOrderForRefund(null)
    }
  }

  // Handle refund confirmation from modal
  const handleRefundConfirm = (amount) => {
    if (selectedOrderForRefund) {
      processRefund(selectedOrderForRefund, amount)
    }
  }

  if (showLoadingSkeleton) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-slate-50 p-4 lg:p-6">
        <OrdersDashboardSkeleton />
      </div>
    )
  }

  return (
    <div className="p-4 lg:p-6 bg-slate-50 min-h-screen w-full max-w-full overflow-x-hidden">
      {userIdFromUrl && (
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/admin/food/customers")}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Customers
          </button>
          <p className="text-sm text-slate-500">
            Showing order history for this customer. Open an order to view payment method, coupon, and full details.
          </p>
        </div>
      )}
      {deliveryPartnerIdFromUrl && (
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/admin/food/delivery-partners")}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Deliverymen
          </button>
          <p className="text-sm text-slate-500">
            Showing all orders assigned to this driver, including admin assignments.
          </p>
        </div>
      )}
      <OrdersTopbar 
        title={
          userIdFromUrl
            ? "Customer Order History"
            : deliveryPartnerIdFromUrl
              ? "Driver Order History"
              : config.title
        } 
        count={hasClientFilters ? count : (paginationMeta.total || count)} 
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        onFilterClick={() => setIsFilterOpen(true)}
        activeFiltersCount={activeFiltersCount}
        onExport={handleExport}
        onSettingsClick={() => setIsSettingsOpen(true)}
      />

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        {[
          {
            label: "Total orders",
            value: orderStats.total,
            icon: Package,
            iconBg: "bg-blue-50",
            iconColor: "text-blue-600",
            display: String(orderStats.total || 0),
          },
          {
            label: "Delivered",
            value: orderStats.delivered,
            icon: CheckCircle,
            iconBg: "bg-emerald-50",
            iconColor: "text-emerald-600",
            display: String(orderStats.delivered || 0),
          },
          {
            label: "In progress",
            value: orderStats.inProgress,
            icon: Truck,
            iconBg: "bg-amber-50",
            iconColor: "text-amber-600",
            display: String(orderStats.inProgress || 0),
          },
          {
            label: "Cancelled",
            value: orderStats.cancelled,
            icon: XCircle,
            iconBg: "bg-rose-50",
            iconColor: "text-rose-600",
            display: String(orderStats.cancelled || 0),
          },
          {
            label: "Total spent",
            value: orderStats.totalSpent,
            icon: IndianRupee,
            iconBg: "bg-slate-100",
            iconColor: "text-slate-700",
            display: formatMoney(orderStats.totalSpent),
          },
        ].map((card) => {
          const Icon = card.icon
          return (
            <div
              key={card.label}
              className="bg-white rounded-xl border border-slate-200 shadow-sm p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 truncate">{card.label}</p>
                  <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums truncate">
                    {card.display}
                  </p>
                </div>
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${card.iconBg}`}>
                  <Icon className={`w-4 h-4 ${card.iconColor}`} />
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <FilterPanel
        isOpen={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        filters={filters}
        setFilters={setFilters}
        onApply={handleApplyFilters}
        onReset={handleResetFilters}
        restaurants={restaurants}
      />
      <SettingsDialog
        isOpen={isSettingsOpen}
        onOpenChange={setIsSettingsOpen}
        visibleColumns={visibleColumns}
        toggleColumn={toggleColumn}
        resetColumns={resetColumns}
      />
      <ViewOrderDialog
        isOpen={isViewOrderOpen}
        onOpenChange={setIsViewOrderOpen}
        order={selectedOrder}
      />
      <RefundModal
        isOpen={refundModalOpen}
        onOpenChange={setRefundModalOpen}
        order={selectedOrderForRefund}
        onConfirm={handleRefundConfirm}
        isProcessing={processingRefund !== null}
      />
      <ReassignDriverModal
        isOpen={reassignModalOpen}
        onOpenChange={setReassignModalOpen}
        order={selectedOrderForReassign}
        onConfirm={handleReassignConfirm}
        isProcessing={processingActionOrderId !== null}
      />
      <OrdersTable 
        orders={filteredOrders} 
        visibleColumns={visibleColumns}
        onViewOrder={handleViewOrder}
        onPrintOrder={handlePrintOrder}
        onRefund={handleRefund}
        onCancelOrder={handleCancelOrder}
        onReassignDriver={handleReassignDriver}
        onDeleteOrder={handleDeleteOrder}
        actionLoadingOrderId={processingActionOrderId}
        {...(hasClientFilters
          ? { pageSize: ORDERS_PAGE_LIMIT }
          : {
              currentPage: paginationMeta.page || currentPage,
              totalPages: paginationMeta.totalPages,
              totalItems: paginationMeta.total,
              pageSize: paginationMeta.limit || ORDERS_PAGE_LIMIT,
              onPageChange: handlePageChange,
            })}
      />
    </div>
  )
}


