import { useEffect, useRef, useState } from "react"
import OutletTag from "@food/components/restaurant/OutletTag"
import { motion } from "framer-motion"
import CodPaymentNote from "@food/components/restaurant/CodPaymentNote";
import {
  ChevronRight,
  Minus,
  Plus,
  Printer,
  Volume2,
  VolumeX,
} from "lucide-react"

const BRAND = "#16A34A"
const BRAND_RGB = "22, 163, 74"

const getOrderTotal = (orderLike) => {
  if (!orderLike) return 0

  const payout = Number(
    orderLike.restaurantPayout
    ?? orderLike.pricing?.total
    ?? orderLike.restaurantEarnings?.payout,
  )
  if (Number.isFinite(payout) && payout > 0) return payout

  const directTotal = Number(orderLike.total)
  if (Number.isFinite(directTotal) && directTotal > 0) return directTotal

  const items = Array.isArray(orderLike.items) ? orderLike.items : []
  return items.reduce((sum, item) => {
    const price = Number(item?.price || 0)
    const qty = Number(item?.quantity || 0)
    return sum + (Number.isFinite(price) ? price : 0) * (Number.isFinite(qty) ? qty : 0)
  }, 0)
}

const getCountdownSeconds = (orderLike) => {
  const deadlineRaw = orderLike?.acceptanceDeadlineAt
  if (!deadlineRaw) return 180
  const deadlineMs = new Date(deadlineRaw).getTime()
  if (!Number.isFinite(deadlineMs)) return 180
  return Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000))
}

const getAcceptanceWindowSeconds = (orderLike) => {
  const snapshotSeconds = Number(orderLike?.acceptanceWindowSeconds)
  if (Number.isFinite(snapshotSeconds) && snapshotSeconds > 0) {
    return Math.round(snapshotSeconds)
  }
  return 180
}

const formatTime = (seconds) => {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
}

const getCookingNote = (order) => {
  const direct = String(order?.note || order?.restaurantNote || "").trim()
  if (direct) return direct
  const fromItems = (Array.isArray(order?.items) ? order.items : [])
    .map((item) => String(item?.specialInstructions || item?.note || "").trim())
    .filter(Boolean)
  return fromItems.length ? fromItems.join(" · ") : ""
}

/**
 * Per-order accept card for the New Orders tab queue.
 * Theme: restaurant green (#16A34A).
 */
export default function NewOrderAcceptCard({
  order,
  isMuted = false,
  onToggleMute,
  onPrint,
  onAccept,
  onReject,
  onExpired,
}) {
  // The restaurant's own prep time (set in its profile) applies to every item; the delay check uses it.
  const [prepTime, setPrepTime] = useState(Number(order?.prepMinutes) > 0 ? Number(order.prepMinutes) : 11)
  const [countdown, setCountdown] = useState(() => getCountdownSeconds(order))
  const [acceptSwipeProgress, setAcceptSwipeProgress] = useState(0)
  const [isAcceptingOrder, setIsAcceptingOrder] = useState(false)
  const acceptSliderRef = useRef(null)
  const acceptSwipeStartXRef = useRef(0)
  const acceptSwipeActiveRef = useRef(false)
  const expiredNotifiedRef = useRef(false)

  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = getCountdownSeconds(order)
      setCountdown(remaining)
      if (remaining <= 0 && !expiredNotifiedRef.current) {
        expiredNotifiedRef.current = true
        onExpired?.(order)
      }
    }, 1000)
    setCountdown(getCountdownSeconds(order))
    return () => clearInterval(timer)
  }, [order, onExpired])

  const totalSeconds = getAcceptanceWindowSeconds(order)
  const fillPercent =
    Number.isFinite(totalSeconds) && totalSeconds > 0
      ? Math.max(0, Math.min(100, (countdown / totalSeconds) * 100))
      : 0
  const fillColor =
    fillPercent > 60
      ? "rgba(22, 163, 74, 0.16)"
      : fillPercent > 30
        ? "rgba(245, 158, 11, 0.18)"
        : "rgba(244, 63, 94, 0.16)"

  const cookingNote = getCookingNote(order)
  const isExpired = countdown <= 0

  const getSliderMetrics = () => {
    const sliderWidth = acceptSliderRef.current?.offsetWidth || 320
    const handleWidth = 44
    const maxTravel = Math.max(sliderWidth - handleWidth - 12, 0)
    return { maxTravel }
  }

  const handleAccept = async () => {
    if (isAcceptingOrder || isExpired) return
    setIsAcceptingOrder(true)
    try {
      await onAccept?.(order, prepTime)
    } catch {
      setIsAcceptingOrder(false)
      setAcceptSwipeProgress(0)
    }
  }

  const handleAcceptSwipeStart = (clientX) => {
    if (isAcceptingOrder || isExpired) return
    acceptSwipeStartXRef.current = clientX
    acceptSwipeActiveRef.current = true
  }

  const handleAcceptSwipeMove = (clientX) => {
    if (!acceptSwipeActiveRef.current || isAcceptingOrder || isExpired) return
    const deltaX = Math.max(clientX - acceptSwipeStartXRef.current, 0)
    const { maxTravel } = getSliderMetrics()
    setAcceptSwipeProgress(Math.min(deltaX / Math.max(maxTravel, 1), 1))
  }

  const handleAcceptSwipeEnd = () => {
    if (!acceptSwipeActiveRef.current || isAcceptingOrder) return
    acceptSwipeActiveRef.current = false

    if (acceptSwipeProgress >= 0.45) {
      setAcceptSwipeProgress(1)
      setTimeout(() => {
        void handleAccept()
      }, 160)
      return
    }

    setAcceptSwipeProgress(0)
  }

  useEffect(() => {
    const handleMouseMove = (event) => {
      if (acceptSwipeActiveRef.current) {
        handleAcceptSwipeMove(event.clientX)
      }
    }
    const handleTouchMove = (event) => {
      if (acceptSwipeActiveRef.current && event.touches[0]) {
        if (typeof event.preventDefault === "function") event.preventDefault()
        handleAcceptSwipeMove(event.touches[0].clientX)
      }
    }
    const handlePointerEnd = () => {
      if (acceptSwipeActiveRef.current) {
        handleAcceptSwipeEnd()
      }
    }

    window.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handlePointerEnd)
    window.addEventListener("touchmove", handleTouchMove, { passive: false })
    window.addEventListener("touchend", handlePointerEnd)
    window.addEventListener("touchcancel", handlePointerEnd)

    return () => {
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handlePointerEnd)
      window.removeEventListener("touchmove", handleTouchMove)
      window.removeEventListener("touchend", handlePointerEnd)
      window.removeEventListener("touchcancel", handlePointerEnd)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acceptSwipeProgress, isAcceptingOrder, isExpired])

  const paymentRaw = order?.paymentMethod || order?.payment?.method
  const paymentMethod =
    paymentRaw != null ? String(paymentRaw).toLowerCase().trim() : ""
  const isCod = paymentMethod === "cash" || paymentMethod === "cod"

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, height: 0 }}
      className="w-full max-w-xl bg-white rounded-[20px] overflow-hidden mb-3 relative"
      style={{
        borderStyle: "solid",
        borderColor: BRAND,
        borderWidth: "2px",
        borderTopWidth: "5px",
        boxShadow: `0 0 0 4px rgba(${BRAND_RGB}, 0.12), 0 10px 28px -8px rgba(${BRAND_RGB}, 0.35)`,
        background: `linear-gradient(180deg, rgba(${BRAND_RGB}, 0.06) 0%, #ffffff 42%)`,
      }}
    >
      <div
        className="px-4 py-2.5 border-b flex items-center justify-between gap-3"
        style={{
          borderColor: `rgba(${BRAND_RGB}, 0.18)`,
          backgroundColor: `rgba(${BRAND_RGB}, 0.08)`,
        }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="relative flex h-2.5 w-2.5">
              <span
                className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                style={{ backgroundColor: BRAND }}
              />
              <span
                className="relative inline-flex rounded-full h-2.5 w-2.5"
                style={{ backgroundColor: BRAND }}
              />
            </span>
            <h3
              className="font-bold tracking-wider text-[11px] uppercase"
              style={{ color: BRAND }}
            >
              New Order
            </h3>
          </div>
          <p className="text-base font-black text-gray-900 tracking-tight truncate">
            {order?.orderId || order?.order_id || "#Order"}
          </p>
          <OutletTag keys={[order?._id, order?.orderMongoId, order?.mongoId, order?.orderId]} name={order?.restaurantName && localStorage.getItem("restaurant_outlet_count") > 1 ? order.restaurantName : ""} />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className="flex flex-col items-end px-3 py-1.5 rounded-xl border mr-1"
            style={{
              borderColor: `rgba(${BRAND_RGB}, 0.25)`,
              backgroundColor: `rgba(${BRAND_RGB}, 0.08)`,
            }}
          >
            <span className="text-[9px] font-black uppercase tracking-widest text-gray-400">
              Accept in
            </span>
            <span
              className="text-sm font-black tabular-nums"
              style={{ color: BRAND }}
            >
              {isExpired ? "00:00" : formatTime(countdown)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onPrint?.(order)}
            className="p-2.5 bg-white shadow-sm border border-gray-100 hover:bg-gray-50 rounded-full transition-colors text-gray-600"
          >
            <Printer className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="p-2.5 bg-white shadow-sm border border-gray-100 hover:bg-gray-50 rounded-full transition-colors text-gray-600"
          >
            {isMuted ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      <div className="px-4 py-3 flex flex-col gap-3">
        {order?.fulfillment === "pickup" && (
          <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-center text-xs font-black uppercase tracking-wide text-orange-700">
            Customer Self Pickup
          </p>
        )}
        {order?.scheduledAt && (
          <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-1.5 text-center text-xs font-black uppercase tracking-wide text-green-700">
            Scheduled for{" "}
            {new Date(order.scheduledAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: true })}
          </p>
        )}
        <div className="border-b border-gray-100 pb-3">
          <p className="text-[11px] text-gray-400 font-bold uppercase tracking-widest mb-2">
            Order Details
          </p>
          <div className="space-y-2 max-h-[30vh] overflow-y-auto pr-1">
            {order?.items?.length ? (
              order.items.map((item, idx) => (
                <div
                  key={idx}
                  className="flex justify-between items-start gap-4"
                >
                  <div className="flex gap-2.5 min-w-0">
                    <span
                      className="text-sm font-black w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                      style={{ color: BRAND, backgroundColor: `rgba(${BRAND_RGB}, 0.1)` }}
                    >
                      {item.quantity}
                    </span>
                    <span className="text-sm font-bold text-gray-900 leading-snug pt-0.5">
                      {item.name}
                    </span>
                  </div>
                  <span className="text-sm font-semibold text-gray-600 shrink-0">
                    ₹{(Number(item.price) || 0) * (Number(item.quantity) || 0)}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-sm text-gray-400 italic">No items found</p>
            )}
          </div>

          {order?.sendCutlery === false && (
            <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 rounded-full border border-amber-100">
              <span className="text-[10px] text-amber-700 font-black uppercase tracking-tight">
                No Cutlery Requested
              </span>
            </div>
          )}

          {cookingNote ? (
            <div
              className="mt-3 rounded-[16px] border px-3.5 py-3"
              style={{
                borderColor: `rgba(${BRAND_RGB}, 0.2)`,
                backgroundColor: `rgba(${BRAND_RGB}, 0.08)`,
              }}
            >
              <p
                className="text-[10px] font-black uppercase tracking-widest mb-1"
                style={{ color: BRAND }}
              >
                Cooking Requests
              </p>
              <p className="text-sm font-bold text-gray-900 leading-snug italic">
                &quot;{cookingNote}&quot;
              </p>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-gray-50 px-3 py-2 rounded-xl border border-gray-100">
              <p className="text-[9px] text-gray-400 font-black uppercase tracking-widest mb-1">
                You Get
              </p>
              <p className="text-base font-black text-gray-900">
                ₹{getOrderTotal(order)}
              </p>
            </div>
            <div className="bg-gray-50 px-3 py-2 rounded-xl border border-gray-100">
              <p className="text-[9px] text-gray-400 font-black uppercase tracking-widest mb-1">
                Payment
              </p>
              <p
                className={`text-sm font-black leading-tight ${isCod ? "text-amber-600" : "text-emerald-600"}`}
              >
                {isCod ? "Cash on Delivery" : "Online Paid"}
              </p>
              <CodPaymentNote order={order} className="mt-1" />
            </div>
          </div>

          <div
            className="flex items-center justify-between px-3 py-2 rounded-xl border"
            style={{
              backgroundColor: `rgba(${BRAND_RGB}, 0.08)`,
              borderColor: `rgba(${BRAND_RGB}, 0.2)`,
            }}
          >
            <span
              className="text-[10px] font-black uppercase tracking-widest"
              style={{ color: BRAND }}
            >
              Prep time for this order
            </span>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setPrepTime(Math.max(1, prepTime - 1))}
                disabled={isAcceptingOrder || isExpired}
                className="w-8 h-8 flex items-center justify-center bg-white shadow-sm border rounded-full transition-all active:scale-90 disabled:opacity-50"
                style={{ borderColor: `rgba(${BRAND_RGB}, 0.25)`, color: BRAND }}
              >
                <Minus className="w-4 h-4 stroke-[3]" />
              </button>
              <span className="text-lg font-black text-gray-900 w-10 text-center">
                {prepTime}
                <span className="text-xs font-bold ml-0.5" style={{ color: BRAND }}>
                  m
                </span>
              </span>
              <button
                type="button"
                onClick={() => setPrepTime(Math.min(120, prepTime + 1))}
                disabled={isAcceptingOrder || isExpired}
                className="w-8 h-8 flex items-center justify-center bg-white shadow-sm border rounded-full transition-all active:scale-90 disabled:opacity-50"
                style={{ borderColor: `rgba(${BRAND_RGB}, 0.25)`, color: BRAND }}
              >
                <Plus className="w-4 h-4 stroke-[3]" />
              </button>
            </div>
          </div>

          <div className="hidden md:flex flex-col gap-1">
            {isExpired ? (
              <div className="w-full h-12 rounded-2xl bg-gray-100 text-gray-500 font-bold text-sm flex items-center justify-center">
                Acceptance window expired
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleAccept()}
                disabled={isAcceptingOrder}
                className="w-full h-11 rounded-xl text-white font-black text-[13px] uppercase tracking-widest active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center"
                style={{
                  backgroundColor: BRAND,
                  boxShadow: `0 8px 20px rgba(${BRAND_RGB}, 0.3)`,
                }}
              >
                {isAcceptingOrder
                  ? "Accepting..."
                  : `Accept Order (${formatTime(countdown)})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => onReject?.(order)}
              disabled={isAcceptingOrder}
              className="w-full py-1.5 rounded-xl font-bold text-[12px] text-gray-400 hover:text-red-500 transition-colors uppercase tracking-widest disabled:opacity-50"
            >
              Decline Order
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 pb-3 flex flex-col gap-2 md:hidden">
        {isExpired ? (
          <div className="w-full h-14 rounded-2xl bg-gray-100 text-gray-500 font-bold text-sm flex items-center justify-center">
            Acceptance window expired
          </div>
        ) : (
          <div
            ref={acceptSliderRef}
            className="relative h-14 rounded-2xl bg-gray-100 overflow-hidden select-none touch-pan-y shadow-inner border border-gray-200"
          >
            <motion.div
              className="absolute inset-y-0 left-0"
              initial={{ width: "100%", backgroundColor: fillColor }}
              animate={{
                width: `${fillPercent}%`,
                backgroundColor: fillColor,
              }}
              transition={{ duration: 1, ease: "linear" }}
            />

            <div className="absolute inset-0 flex items-center justify-center px-12">
              <span className="relative z-10 text-sm font-black text-gray-500 text-center tracking-tight">
                {isAcceptingOrder
                  ? "Accepting..."
                  : `Slide to accept (${formatTime(countdown)})`}
              </span>
            </div>

            <motion.button
              type="button"
              className="absolute left-1.5 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[12px] text-white shadow-lg active:scale-95 transition-transform"
              style={{
                backgroundColor: BRAND,
                x: (() => {
                  const { maxTravel } = getSliderMetrics()
                  return acceptSwipeProgress * maxTravel
                })(),
              }}
              onMouseDown={(e) => handleAcceptSwipeStart(e.clientX)}
              onTouchStart={(e) =>
                handleAcceptSwipeStart(e.touches[0].clientX)
              }
              disabled={isAcceptingOrder}
            >
              <ChevronRight className="w-6 h-6 stroke-[3]" />
            </motion.button>
          </div>
        )}

        <button
          type="button"
          onClick={() => onReject?.(order)}
          disabled={isAcceptingOrder}
          className="w-full py-3 rounded-2xl font-bold text-[13px] text-gray-400 hover:text-red-500 transition-colors uppercase tracking-widest disabled:opacity-50"
        >
          Decline Order
        </button>
      </div>
    </motion.div>
  )
}
