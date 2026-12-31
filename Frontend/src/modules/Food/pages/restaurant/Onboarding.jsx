import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearchParams, useLocation } from "react-router-dom"
import { Input } from "@food/components/ui/input"
import { Button } from "@food/components/ui/button"
import { Label } from "@food/components/ui/label"
import { Image as ImageIcon, Upload, Clock, Calendar as CalendarIcon, X } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@food/components/ui/popover"
import { Calendar } from "@food/components/ui/calendar"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@food/components/ui/select"
import { restaurantAPI, uploadAPI } from "@food/api"
import { MobileTimePicker } from "@mui/x-date-pickers/MobileTimePicker"
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider"
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns"
import {
  determineStepToShow,
  getCompletedOnboardingSteps,
  getOnboardingStorageKey,
} from "@food/utils/onboardingUtils"
import OnboardingShell from "@food/components/restaurant/onboarding/OnboardingShell"
import OnboardingField, {
  OnboardingSection,
  onboardingInputClass,
} from "@food/components/restaurant/onboarding/OnboardingField"
import RestaurantLocationMapPicker from "@food/components/restaurant/onboarding/RestaurantLocationMapPicker"
import { CUISINE_OPTIONS } from "@food/components/restaurant/onboarding/onboardingSteps"
import { toast } from "sonner"
import { useCompanyName } from "@food/hooks/useCompanyName"
import { clearModuleAuth, clearAuthData } from "@food/utils/auth"
import { invalidateRestaurantAccessGuardCache } from "@food/components/restaurant/RestaurantAccessGuard"
import { invalidateRestaurantSession } from "@food/context/RestaurantSessionContext"
import { ImageSourcePicker } from "@food/components/ImageSourcePicker"
import PartnerPolicyGate from "@/shared/components/PartnerPolicyGate"
import { isFlutterBridgeAvailable } from "@food/utils/imageUploadUtils"
import { EMAIL_REGEX } from "@/shared/utils/emailValidation"
import { DAY_NAMES, getDefaultDays } from "@food/utils/outletTimingsUtils"
const debugLog = (...args) => {}
const debugWarn = (...args) => {}
const debugError = (...args) => {}


const daysOfWeek = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

const DAY_ABBREV = {
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
  Sunday: "Sun",
}

const DRAFT_NAME_VALUES = new Set([
  "",
  "pending",
  "pending registration",
  "__draft__",
  "draft",
  "new restaurant",
])

const sanitizeDraftDisplayValue = (value) => {
  const trimmed = String(value || "").trim()
  if (!trimmed || DRAFT_NAME_VALUES.has(trimmed.toLowerCase())) return ""
  return trimmed
}

const resolveDietaryType = (source = {}, fallback = {}) => {
  const explicit = source.dietaryType || fallback.dietaryType
  if (explicit === "veg" || explicit === "non_veg" || explicit === "mixed") return explicit
  if (typeof source.pureVegRestaurant === "boolean") {
    return source.pureVegRestaurant ? "veg" : "non_veg"
  }
  if (typeof fallback.pureVegRestaurant === "boolean") {
    return fallback.pureVegRestaurant ? "veg" : null
  }
  return null
}

const DIETARY_OPTIONS = [
  { value: "veg", label: "Veg" },
  { value: "non_veg", label: "Non veg" },
  { value: "mixed", label: "Mixed" },
]

function DietTypeIcon({ type, size = "sm", className = "" }) {
  const box = size === "lg" ? "h-5 w-5" : "h-4 w-4"
  const dot = size === "lg" ? "h-2.5 w-2.5" : "h-2 w-2"

  if (type === "mixed") {
    return (
      <div className={`flex flex-shrink-0 items-center gap-0.5 ${className}`}>
        <div className={`${box} flex items-center justify-center rounded-sm border-2 border-green-600 bg-green-50`}>
          <div className={`${dot} rounded-full bg-green-600`} />
        </div>
        <div className={`${box} flex items-center justify-center rounded-sm border-2 border-red-600 bg-red-50`}>
          <div className={`${dot} rounded-full bg-red-600`} />
        </div>
      </div>
    )
  }

  const isVeg = type === "veg"
  return (
    <div
      className={`${box} flex flex-shrink-0 items-center justify-center rounded-sm border-2 ${className} ${
        isVeg ? "border-green-600 bg-green-50" : "border-red-600 bg-red-50"
      }`}
    >
      <div className={`${dot} rounded-full ${isVeg ? "bg-green-600" : "bg-red-600"}`} />
    </div>
  )
}

const ONBOARDING_STORAGE_KEY = () => getOnboardingStorageKey()
const PAN_NUMBER_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/
const GST_NUMBER_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const FSSAI_NUMBER_REGEX = /^\d{14}$/
const BANK_ACCOUNT_NUMBER_REGEX = /^\d{9,18}$/
const IFSC_CODE_REGEX = /^[A-Z0-9]{11}$/
const OWNER_NAME_REGEX = /^[A-Za-z ]+$/
const ACCOUNT_HOLDER_NAME_REGEX = /^[A-Za-z ]+$/
const GST_LEGAL_NAME_REGEX = /^[A-Za-z ]+$/
const LOCAL_IMAGE_FILE_ACCEPT = ".jpg,.jpeg,.png,.webp,.heic,.heif"
const GALLERY_IMAGE_ACCEPT =
  ".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif"
const DOCUMENT_ACCEPT = `${GALLERY_IMAGE_ACCEPT},.pdf,application/pdf`
let onboardingFileCache = {
  step2: {
    menuImages: [],
    profileImage: null,
  },
  step3: {
    panImage: null,
    gstImage: null,
    fssaiImage: null,
  },
}

// IndexedDB helpers for persistent file storage.
// Flutter InAppWebView can stall on indexedDB.open / transactions forever
// (storage quota, blocked upgrade, or no onsuccess). Always race with a timeout
// so onboarding hydration never hangs on "Loading...".
const ONBOARDING_FILES_DB = "RestaurantOnboardingFiles"
const FILES_STORE = "files"
const INDEXED_DB_TIMEOUT_MS = 2500
let indexedDbUnavailable = false

const withIndexedDbTimeout = (promise, label = "IndexedDB") => {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${label} timed out`)),
        INDEXED_DB_TIMEOUT_MS,
      )
    }),
  ]).finally(() => clearTimeout(timer))
}

const openOnboardingFilesDB = () => {
  if (indexedDbUnavailable || typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB unavailable"))
  }
  const openPromise = new Promise((resolve, reject) => {
    try {
      const request = indexedDB.open(ONBOARDING_FILES_DB, 1)
      request.onupgradeneeded = (e) => {
        const db = e.target.result
        if (!db.objectStoreNames.contains(FILES_STORE)) {
          db.createObjectStore(FILES_STORE)
        }
      }
      request.onsuccess = (e) => resolve(e.target.result)
      request.onerror = (e) => reject(e.target.error || new Error("IndexedDB open failed"))
      request.onblocked = () => reject(new Error("IndexedDB open blocked"))
    } catch (err) {
      reject(err)
    }
  })
  return withIndexedDbTimeout(openPromise, "IndexedDB open").catch((err) => {
    indexedDbUnavailable = true
    throw err
  })
}

const saveFileToDB = async (key, file) => {
  if (!file || !isUploadableFile(file) || indexedDbUnavailable) return
  try {
    const db = await openOnboardingFilesDB()
    const tx = db.transaction(FILES_STORE, "readwrite")
    tx.objectStore(FILES_STORE).put(file, key)
    await withIndexedDbTimeout(
      new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => reject(tx.error || new Error("IndexedDB write transaction failed"))
        tx.onabort = () => reject(tx.error || new Error("IndexedDB write transaction aborted"))
      }),
      "IndexedDB write",
    )
  } catch (err) {
    debugError("IndexedDB save failed:", err)
  }
}

const getFileFromDB = async (key) => {
  if (indexedDbUnavailable) return null
  try {
    const db = await openOnboardingFilesDB()
    const tx = db.transaction(FILES_STORE, "readonly")
    const request = tx.objectStore(FILES_STORE).get(key)
    return await withIndexedDbTimeout(
      new Promise((resolve) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(null)
        tx.onabort = () => resolve(null)
      }),
      "IndexedDB read",
    )
  } catch (err) {
    debugError("IndexedDB load failed:", err)
    return null
  }
}

const deleteFileFromDB = async (key) => {
  if (indexedDbUnavailable) return
  try {
    const db = await openOnboardingFilesDB()
    const tx = db.transaction(FILES_STORE, "readwrite")
    tx.objectStore(FILES_STORE).delete(key)
    await withIndexedDbTimeout(
      new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => reject(tx.error || new Error("IndexedDB delete transaction failed"))
        tx.onabort = () => reject(tx.error || new Error("IndexedDB delete transaction aborted"))
      }),
      "IndexedDB delete",
    )
  } catch (err) {
    debugError("IndexedDB delete failed:", err)
  }
}

const clearAllFilesFromDB = async () => {
  if (indexedDbUnavailable) return
  try {
    const db = await openOnboardingFilesDB()
    const tx = db.transaction(FILES_STORE, "readwrite")
    tx.objectStore(FILES_STORE).clear()
    await withIndexedDbTimeout(
      new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => reject(tx.error || new Error("IndexedDB clear transaction failed"))
        tx.onabort = () => reject(tx.error || new Error("IndexedDB clear transaction aborted"))
      }),
      "IndexedDB clear",
    )
  } catch (err) {
    debugError("IndexedDB clear failed:", err)
  }
}

const getUploadableMenuFiles = (menuImages = []) =>
  (Array.isArray(menuImages) ? menuImages : [])
    .filter((img) => isUploadableFile(img))
    .slice(0, 10)

const persistMenuImagesToDB = async (menuImages = []) => {
  const uploadableMenuFiles = getUploadableMenuFiles(menuImages)
  for (let i = 0; i < 10; i++) {
    const file = uploadableMenuFiles[i]
    if (file) {
      await saveFileToDB(`menuImage_${i}`, file)
    } else {
      await deleteFileFromDB(`menuImage_${i}`)
    }
  }
}

const isUploadableFile = (value) => {
  if (!value || typeof value !== "object") return false

  if (typeof File !== "undefined" && value instanceof File) return true
  if (typeof Blob !== "undefined" && value instanceof Blob) return true

  return (
    typeof value.size === "number" &&
    (typeof value.slice === "function" || typeof value.arrayBuffer === "function")
  )
}

const normalizePhoneDigits = (value) => {
  const digits = String(value || "").replace(/\D/g, "")
  // For India, users often provide 12 digits (starting with 91). 
  // We strictly need the last 10 digits for the national mobile number.
  return digits.slice(-10)
}

const normalizePincode = (value) => String(value || "").replace(/\D/g, "").slice(0, 6)

const getVerifiedPhoneFromStoredRestaurant = () => {
  try {
    const pending = localStorage.getItem("restaurant_pendingPhone")
    if (pending && pending.trim()) {
      return pending.trim()
    }

    const storedUser = localStorage.getItem("restaurant_user")
    if (!storedUser) return ""
    const user = JSON.parse(storedUser)
    const candidates = [
      user?.ownerPhone,
      user?.primaryContactNumber,
      user?.phone,
      user?.phoneNumber,
      user?.mobile,
      user?.contactNumber,
      user?.contact?.phone,
      user?.owner?.phone,
      user?.restaurant?.phone,
    ]
    const phone = candidates.find((value) => typeof value === "string" && value.trim())
    return phone ? phone.trim() : ""
  } catch {
    return ""
  }
}

const normalizeEmail = (val) => {
  let email = String(val || "").toLowerCase().trim()
  // Auto-correct common Gmail typos
  email = email.replace(/@(gnail|gamil|gimail|gnil)\.com$/i, "@gmail.com")
  return email
}

const normalizeAccountTypeValue = (value) => {
  const normalized = String(value || "").trim().toLowerCase()
  if (normalized === "saving" || normalized === "savings") return "Saving"
  if (normalized === "current") return "Current"
  return ""
}

const formatNameToCapital = (str) => {
  if (!str) return ""
  return str.split(" ").map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ")
}

const normalizeIFSC = (val) => String(val || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 11)
const normalizePAN = (val) => String(val || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10)
const normalizeGST = (val) => String(val || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15)
const normalizeBankAcc = (val) => String(val || "").replace(/\D/g, "").slice(0, 18)

const getTodayLocalYMD = () => formatDateToLocalYMD(new Date())

// Helper functions for localStorage
const saveOnboardingToLocalStorage = (step1, step2, step3, currentStep) => {
  try {
    // Persist only stable URL-based values. File/Blob objects are not serializable and
    // restoring metadata-only placeholders breaks preview/upload flows.
    const serializableStep2 = {
      ...step2,
      menuImages: (step2.menuImages || []).filter(
        (img) => !isUploadableFile(img) && (img?.url || (typeof img === "string" && img.trim()))
      ),
      profileImage:
        !isUploadableFile(step2.profileImage) &&
        (step2.profileImage?.url || (typeof step2.profileImage === "string" && step2.profileImage.trim()))
          ? step2.profileImage
          : null,
    }

    const serializableStep3 = {
      ...step3,
      panImage:
        !isUploadableFile(step3.panImage) &&
        (step3.panImage?.url || (typeof step3.panImage === "string" && step3.panImage.trim()))
          ? step3.panImage
          : null,
      gstImage:
        !isUploadableFile(step3.gstImage) &&
        (step3.gstImage?.url || (typeof step3.gstImage === "string" && step3.gstImage.trim()))
          ? step3.gstImage
          : null,
      fssaiImage:
        !isUploadableFile(step3.fssaiImage) &&
        (step3.fssaiImage?.url || (typeof step3.fssaiImage === "string" && step3.fssaiImage.trim()))
          ? step3.fssaiImage
          : null,
    }

    const dataToSave = {
      step1,
      step2: serializableStep2,
      step3: serializableStep3,
      currentStep,
      timestamp: Date.now(),
    }
    localStorage.setItem(ONBOARDING_STORAGE_KEY(), JSON.stringify(dataToSave))
  } catch (error) {
    debugError("Failed to save onboarding data to localStorage:", error)
  }
}

const loadOnboardingFromLocalStorage = () => {
  try {
    const stored = localStorage.getItem(ONBOARDING_STORAGE_KEY())
    if (stored) {
      return JSON.parse(stored)
    }
  } catch (error) {
    debugError("Failed to load onboarding data from localStorage:", error)
  }
  return null
}

const clearOnboardingFromLocalStorage = () => {
  try {
    localStorage.removeItem(ONBOARDING_STORAGE_KEY())
  } catch (error) {
    debugError("Failed to clear onboarding data from localStorage:", error)
  }
}

const syncOnboardingFileCache = (step2, step3) => {
  onboardingFileCache = {
    step2: {
      menuImages: (step2?.menuImages || []).filter((img) => isUploadableFile(img)),
      profileImage: isUploadableFile(step2?.profileImage) ? step2.profileImage : null,
    },
    step3: {
      panImage: isUploadableFile(step3?.panImage) ? step3.panImage : null,
      gstImage: isUploadableFile(step3?.gstImage) ? step3.gstImage : null,
      fssaiImage: isUploadableFile(step3?.fssaiImage) ? step3.fssaiImage : null,
    },
  }
}

const clearOnboardingFileCache = () => {
  onboardingFileCache = {
    step2: {
      menuImages: [],
      profileImage: null,
    },
    step3: {
      panImage: null,
      gstImage: null,
      fssaiImage: null,
    },
  }
}

// Helper function to convert "HH:mm" string to Date object
const stringToTime = (timeString) => {
  const normalized = normalizeTimeValue(timeString)
  if (!normalized || !normalized.includes(":")) {
    return null
  }
  const [hours, minutes] = normalized.split(":").map(Number)
  return new Date(2000, 0, 1, hours || 0, minutes || 0)
}

// Helper function to convert Date object to "HH:mm" string
const timeToString = (date) => {
  if (!date) return ""
  const hours = date.getHours().toString().padStart(2, "0")
  const minutes = date.getMinutes().toString().padStart(2, "0")
  return `${hours}:${minutes}`
}

const normalizeTimeValue = (value) => {
  if (!value) return ""

  const raw = String(value).trim()
  if (!raw) return ""

  const to24Hour = (h, m, period) => {
    let hours = Number(h)
    const minutes = Number(m)
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return ""
    if (minutes < 0 || minutes > 59) return ""
    const p = String(period || "").toUpperCase()
    if (p === "AM") {
      if (hours === 12) hours = 0
    } else if (p === "PM") {
      if (hours !== 12) hours += 12
    }
    if (hours < 0 || hours > 23) return ""
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
  }

  // Already in HH:mm format
  if (/^\d{2}:\d{2}$/.test(raw)) {
    const [h, m] = raw.split(":").map(Number)
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      return ""
    }
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
  }

  // Handle H:mm by zero-padding hour
  if (/^\d{1}:\d{2}$/.test(raw)) {
    const [h, m] = raw.split(":")
    return to24Hour(h, m, "")
  }

  // Handle 12-hour format (e.g. "10:00 AM", "9:30pm")
  const ampm = raw.match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])$/)
  if (ampm) {
    return to24Hour(ampm[1], ampm[2], ampm[3])
  }

  // Fallback for ISO / Date-like strings
  const parsed = new Date(raw)
  if (!Number.isNaN(parsed.getTime())) {
    return timeToString(parsed)
  }

  return ""
}

const timeStringToMinutes = (value) => {
  const normalized = normalizeTimeValue(value)
  if (!normalized || !/^\d{2}:\d{2}$/.test(normalized)) return null
  const [hours, minutes] = normalized.split(":").map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return hours * 60 + minutes
}

const deriveLegacyFromOutletTimings = (outletTimings = {}) => {
  const openDays = []
  let openingTime = ""
  let closingTime = ""
  for (const day of DAY_NAMES) {
    const slot = outletTimings[day]
    if (slot?.isOpen !== false) {
      openDays.push(DAY_ABBREV[day])
      if (!openingTime && slot?.openingTime) {
        openingTime = slot.openingTime
        closingTime = slot.closingTime || ""
      }
    }
  }
  return { openDays, openingTime, closingTime }
}

const outletTimingsFromLegacy = (openDays = [], openingTime = "", closingTime = "") => {
  const days = getDefaultDays()
  for (const day of DAY_NAMES) {
    const abbrev = DAY_ABBREV[day]
    const isOpen = openDays.includes(abbrev) || openDays.includes(day)
    days[day] = {
      isOpen,
      openingTime: normalizeTimeValue(openingTime) || "09:00",
      closingTime: normalizeTimeValue(closingTime) || "22:00",
    }
  }
  return days
}

const formatTime12Hour = (timeStr) => {
  if (!timeStr || typeof timeStr !== "string" || !timeStr.includes(":")) return "--:-- --"
  const [h, m] = timeStr.split(":").map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr
  const period = h >= 12 ? "PM" : "AM"
  const hour = h % 12 || 12
  return `${hour}:${String(m).padStart(2, "0")} ${period}`
}

const formatDateToLocalYMD = (date) => {
  if (!date || Number.isNaN(date.getTime?.())) return ""
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

const parseLocalYMDDate = (value) => {
  if (!value || typeof value !== "string") return undefined
  const parts = value.split("-").map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return undefined
  const [year, month, day] = parts
  return new Date(year, month - 1, day)
}

function TimeSelector({ label, value, onChange }) {
  const committedValue = stringToTime(value)
  const [pickerValue, setPickerValue] = useState(committedValue)

  useEffect(() => {
    setPickerValue(committedValue)
  }, [value])

  const handleTimeAccept = (newValue) => {
    setPickerValue(newValue || null)
    if (!newValue) {
      onChange("")
      return
    }
    const timeString = timeToString(newValue)
    if (timeString) {
      onChange(timeString)
    }
  }

  return (
    <div className="border border-gray-200 rounded-md px-3 py-2 bg-gray-50/60">
      <div className="flex items-center gap-2 mb-2">
        <Clock className="w-4 h-4 text-gray-800" />
        <span className="text-xs font-medium text-gray-900">{label}</span>
      </div>
      <MobileTimePicker ampm={true}
        value={pickerValue}
        onChange={(newValue) => setPickerValue(newValue)}
        onAccept={handleTimeAccept}
        slotProps={{
          textField: {
            variant: "outlined",
            size: "small",
            placeholder: "Select time",
            sx: {
              "& .MuiOutlinedInput-root": {
                height: "36px",
                fontSize: "12px",
                backgroundColor: "white",
                "& fieldset": {
                  borderColor: "#e5e7eb",
                },
                "&:hover fieldset": {
                  borderColor: "#d1d5db",
                },
                "&.Mui-focused fieldset": {
                  borderColor: "#000",
                },
              },
              "& .MuiInputBase-input": {
                padding: "8px 12px",
                fontSize: "12px",
              },
            },
            onBlur: (event) => {
              const normalized = normalizeTimeValue(event?.target?.value)
              if (normalized) {
                onChange(normalized)
              }
            },
          },
        }}
        format="hh:mm a"
      />
    </div>
  )
}

export default function RestaurantOnboarding() {
  const companyName = useCompanyName()
  const navigate = useNavigate()
  const location = useLocation()
  const rejectionNotice = location.state?.isRejected
    ? String(location.state?.rejectionReason || "").trim()
    : ""
  const [searchParams, setSearchParams] = useSearchParams()
  const [step, setStep] = useState(1)
  const [maxAllowedStep, setMaxAllowedStep] = useState(1)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const handleLogout = async () => {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      await restaurantAPI.logout()
      clearModuleAuth("restaurant")
      clearAuthData()
      // Clear onboarding data and files
      clearOnboardingFromLocalStorage()
      await clearAllFilesFromDB()
      
      window.dispatchEvent(new Event("restaurantAuthChanged"))
      navigate("/food/restaurant/login", { replace: true })
    } catch (error) {
      debugError("Logout failed:", error)
      clearModuleAuth("restaurant")
      navigate("/food/restaurant/login", { replace: true })
    } finally {
      setIsLoggingOut(false)
    }
  }

  const [verifiedPhoneNumber, setVerifiedPhoneNumber] = useState("")
  const [keyboardInset, setKeyboardInset] = useState(0)
  const [isEditing, setIsEditing] = useState(true)
  const [hasExistingRestaurantProfile, setHasExistingRestaurantProfile] = useState(false)
  const [isFssaiCalendarOpen, setIsFssaiCalendarOpen] = useState(false)
  const [isOnboardingHydrated, setIsOnboardingHydrated] = useState(false)
  const [locationInZone, setLocationInZone] = useState(false)

  const goToStep = (nextStep, { replaceUrl = true, maxStep } = {}) => {
    const requested = Math.min(3, Math.max(1, Number(nextStep) || 1))
    const allowedCap = maxStep ?? maxAllowedStep
    const safeStep = requested > allowedCap ? allowedCap : requested
    setStep(safeStep)
    if (replaceUrl) {
      setSearchParams({ step: String(safeStep) }, { replace: true, state: location.state })
    }
    window.scrollTo({ top: 0, behavior: "instant" })
  }

  const [step1, setStep1] = useState({
    restaurantName: "",
    dietaryType: null,
    ownerName: "",
    ownerEmail: "",
    ownerPhone: "",
    primaryContactNumber: "",
    zoneId: "",
    location: {
      formattedAddress: "",
      addressLine1: "",
      addressLine2: "",
      area: "",
      city: "",
      state: "",
      pincode: "",
      landmark: "",
      latitude: "",
      longitude: "",
    },
  })

  const [step2, setStep2] = useState({
    menuImages: [],
    profileImage: null,
    cuisines: [],
    estimatedDeliveryTime: "",
    openingTime: "",
    closingTime: "",
    openDays: [],
    outletTimings: getDefaultDays(),
  })

  // Other outlets of the same owner (names only): created when the restaurant is approved.
  const [plannedOutlets, setPlannedOutlets] = useState([])
  const [step3, setStep3] = useState({
    panNumber: "",
    nameOnPan: "",
    panImage: null,
    gstRegistered: false,
    gstNumber: "",
    gstLegalName: "",
    gstAddress: "",
    gstImage: null,
    fssaiNumber: "",
    fssaiExpiry: "",
    fssaiImage: null,
    accountNumber: "",
    confirmAccountNumber: "",
    ifscCode: "",
    accountHolderName: "",
    accountType: "",
  })

  const completedSteps = useMemo(
    () => getCompletedOnboardingSteps(step1, step2, step3),
    [step1, step2, step3],
  )

  // Lightweight check to disable the Continue button until minimum required fields are filled.
  // This does NOT replace the full validateStep*() logic — it only gates the button visually.
  const isCurrentStepValid = useMemo(() => {
    if (step === 1) {
      return (
        Boolean(step1.restaurantName?.trim()) &&
        Boolean(step1.dietaryType) &&
        Boolean(step1.ownerName?.trim()) &&
        Boolean(step1.ownerEmail?.trim()) &&
        Boolean(step1.ownerPhone?.trim()) &&
        Boolean(step1.primaryContactNumber?.trim()) &&
        Boolean(step1.zoneId?.trim()) &&
        Boolean(locationInZone) &&
        Number.isFinite(Number(step1.location?.latitude)) &&
        Number.isFinite(Number(step1.location?.longitude)) &&
        Boolean(step1.location?.area?.trim()) &&
        Boolean(step1.location?.city?.trim()) &&
        Boolean(step1.location?.pincode?.trim())
      )
    }
    if (step === 2) {
      const hasMenuImages =
        (step2.menuImages || []).filter(
          (img) =>
            isUploadableFile(img) ||
            (img?.url && typeof img.url === "string") ||
            (typeof img === "string" && img.trim()),
        ).length > 0
      const hasProfileImage =
        Boolean(step2.profileImage) &&
        (isUploadableFile(step2.profileImage) ||
          (step2.profileImage?.url && typeof step2.profileImage.url === "string") ||
          (typeof step2.profileImage === "string" && step2.profileImage.trim()))
      const openDayCount = DAY_NAMES.filter((day) => step2.outletTimings?.[day]?.isOpen !== false).length
      const hasValidDayTimes = DAY_NAMES.every((day) => {
        const slot = step2.outletTimings?.[day]
        if (slot?.isOpen === false) return true
        return (
          timeStringToMinutes(slot?.openingTime) !== null &&
          timeStringToMinutes(slot?.closingTime) !== null
        )
      })
      return (
        (step2.cuisines || []).length > 0 &&
        hasMenuImages &&
        hasProfileImage &&
        openDayCount > 0 &&
        hasValidDayTimes &&
        Boolean(step2.estimatedDeliveryTime?.trim())
      )
    }
    if (step === 3) {
      // PAN fields are optional on the form, so they must not gate the button.
      const baseValid =
        Boolean(step3.accountNumber?.trim()) &&
        Boolean(step3.confirmAccountNumber?.trim()) &&
        Boolean(step3.ifscCode?.trim()) &&
        Boolean(step3.accountHolderName?.trim()) &&
        Boolean(step3.accountType?.trim())
      return baseValid
    }
    return true
  }, [step, step1, step2, step3, locationInZone])

  const previewUrlCacheRef = useRef(new Map())
  const menuImagesInputRef = useRef(null)
  const profileImageInputRef = useRef(null)
  const panImageInputRef = useRef(null)
  const gstImageInputRef = useRef(null)
  const fssaiImageInputRef = useRef(null)
  const [sourcePicker, setSourcePicker] = useState({
    isOpen: false,
    title: "",
    onSelectFile: null,
    fileNamePrefix: "camera-image",
    fallbackInputRef: null,
  })

  const getPreviewImageUrl = (value) => {
    if (!value) return null
    if (typeof value === "string") return value
    if (value?.url && typeof value.url === "string") return value.url

    if (isUploadableFile(value)) {
      const cache = previewUrlCacheRef.current
      const cached = cache.get(value)
      if (cached) return cached
      try {
        const objectUrl = URL.createObjectURL(value)
        cache.set(value, objectUrl)
        return objectUrl
      } catch {
        return null
      }
    }

    return null
  }

  const openImageSourcePicker = ({ title, onSelectFile, fileNamePrefix, fallbackInputRef }) => {
    setSourcePicker({
      isOpen: true,
      title: title || "Select image source",
      onSelectFile,
      fileNamePrefix: fileNamePrefix || "camera-image",
      fallbackInputRef: fallbackInputRef || null,
    })
  }

  const closeImageSourcePicker = () => {
    setSourcePicker((prev) => ({ ...prev, isOpen: false }))
  }

  const handleMenuImagesSelected = (files = []) => {
    if (!files.length) return
    const nextMenuImages = [...(step2.menuImages || []), ...files]
    setStep2((prev) => ({
      ...prev,
      menuImages: nextMenuImages,
    }))
    void persistMenuImagesToDB(nextMenuImages)
  }

  const handleProfileImageSelected = (file) => {
    if (!file) return
    setStep2((prev) => ({
      ...prev,
      profileImage: file,
    }))
    void saveFileToDB("profileImage", file)
  }

  const handlePanImageSelected = (file) => {
    if (!file) return
    setStep3((prev) => ({ ...prev, panImage: file }))
  }

  const handleGstImageSelected = (file) => {
    if (!file) return
    setStep3((prev) => ({ ...prev, gstImage: file }))
  }

  const handleFssaiImageSelected = (file) => {
    if (!file) return
    setStep3((prev) => ({ ...prev, fssaiImage: file }))
  }

  const isPersistedImageValue = (value) =>
    !isUploadableFile(value) &&
    ((typeof value === "string" && value.trim()) ||
      (value?.url && typeof value.url === "string"))

  const getPersistedImagePayload = (value) => {
    if (typeof value === "string" && value.trim()) {
      return { url: value.trim(), publicId: null }
    }

    if (value?.url && typeof value.url === "string" && value.url.trim()) {
      return {
        url: value.url.trim(),
        publicId: value.publicId || null,
      }
    }

    return null
  }

  const toPersistedMenuImagesPayload = (menuImages = []) =>
    (Array.isArray(menuImages) ? menuImages : [])
      .filter((img) => isPersistedImageValue(img))
      .map((img) =>
        typeof img === "string"
          ? img
          : {
              url: img.url,
              publicId: img.publicId || null,
            },
      )

  const handleRemoveMenuImage = async (indexToRemove) => {
    const currentMenuImages = step2.menuImages || []
    const imageToRemove = currentMenuImages[indexToRemove]
    const nextMenuImages = currentMenuImages.filter((_, i) => i !== indexToRemove)

    setStep2((prev) => ({
      ...prev,
      menuImages: nextMenuImages,
    }))
    await persistMenuImagesToDB(nextMenuImages)

    if (!isPersistedImageValue(imageToRemove) || !hasExistingRestaurantProfile) {
      return
    }

    try {
      await restaurantAPI.updateProfile({
        menuImages: toPersistedMenuImagesPayload(nextMenuImages),
      })
      toast.success("Menu image removed")
    } catch (error) {
      setStep2((prev) => ({
        ...prev,
        menuImages: currentMenuImages,
      }))
      await persistMenuImagesToDB(currentMenuImages)
      toast.error(error?.response?.data?.message || "Failed to remove menu image")
    }
  }

  const handleRemoveProfileImage = async () => {
    const currentProfileImage = step2.profileImage
    setStep2((prev) => ({
      ...prev,
      profileImage: null,
    }))

    if (!isPersistedImageValue(currentProfileImage) || !hasExistingRestaurantProfile) {
      return
    }

    try {
      await restaurantAPI.updateProfile({ profileImage: "" })
      toast.success("Profile image removed")
    } catch (error) {
      setStep2((prev) => ({
        ...prev,
        profileImage: currentProfileImage,
      }))
      toast.error(error?.response?.data?.message || "Failed to remove profile image")
    }
  }

  const resolveImageForProfileUpdate = async (value, folder) => {
    if (!value) return null

    if (isUploadableFile(value)) {
      const uploaded = await handleUpload(value, folder)
      return uploaded || null
    }

    return getPersistedImagePayload(value)
  }

  const resolveMenuImagesForProfileUpdate = async (menuImages = []) => {
    const items = Array.isArray(menuImages) ? menuImages : []
    const resolved = await Promise.all(
      items.map(async (image) => {
        if (isUploadableFile(image)) {
          return handleUpload(image, "food/restaurants/menu")
        }

        return getPersistedImagePayload(image)
      }),
    )

    return resolved.filter((image) => image?.url)
  }


  // Load from localStorage on mount and check URL parameter
  useEffect(() => {
    setVerifiedPhoneNumber(getVerifiedPhoneFromStoredRestaurant())

    // Check if step is specified in URL (from OTP login redirect)
    // NOTE: Read searchParams via window.location to avoid adding searchParams as a dependency.
    // Adding searchParams as a dep causes this effect to re-run every time setSearchParams is
    // called inside the effect, which creates an infinite load loop and double API calls.
    const urlParams = new URLSearchParams(window.location.search)
    const stepParam = urlParams.get("step")
    if (stepParam) {
      const stepNum = parseInt(stepParam, 10)
      if (stepNum >= 1 && stepNum <= 3) {
        setStep(stepNum)
      }
    }

    const loadData = async () => {
      try {
        setLoading(true);
        const currentPhone = getVerifiedPhoneFromStoredRestaurant()
        const localData = loadOnboardingFromLocalStorage()
        
        // 1. Fetch onboarding progress from API
        let progressPayload = null
        let apiData = null
        try {
          const progressRes = await restaurantAPI.getOnboardingProgress()
          progressPayload =
            progressRes?.data?.data?.onboarding || progressRes?.data?.onboarding
          const currentRes = await restaurantAPI.getCurrentRestaurant()
          apiData =
            currentRes?.data?.data?.restaurant || currentRes?.data?.restaurant
        } catch (err) {
          debugError("API fetch skipped/failed:", err)
        }

        const onboardingStatus = String(
          progressPayload?.onboardingStatus || apiData?.onboardingStatus || "",
        ).toUpperCase()
        const allowedStep = Math.min(
          3,
          Math.max(1, Number(progressPayload?.currentStep) || 1),
        )
        setMaxAllowedStep(allowedStep)
        setHasExistingRestaurantProfile(onboardingStatus === "APPROVED")

        const onboardingData = progressPayload?.onboarding || apiData?.onboarding || {}
        if (apiData || progressPayload) {
          const onboarding = onboardingData
          const s1 = onboarding.step1 || {}
          const s2 = onboarding.step2 || {}
          const s3 = onboarding.step3 || {}
          const loc = s1.location || apiData?.location || {}
          const pay = s3.bank || apiData?.bankAccount || {}

          setStep1(prev => ({
            ...prev,
            restaurantName: sanitizeDraftDisplayValue(s1.restaurantName || apiData?.name),
            dietaryType: resolveDietaryType(s1, apiData || {}),
            ownerName: sanitizeDraftDisplayValue(s1.ownerName || apiData?.ownerName),
            ownerEmail: s1.ownerEmail || apiData?.email || "",
            ownerPhone: normalizePhoneDigits(s1.ownerPhone || apiData?.phone || ""),
            primaryContactNumber: normalizePhoneDigits(
              s1.primaryContactNumber || apiData?.primaryContactNumber || "",
            ),
            zoneId: s1.zoneId || apiData?.zoneId || "",
            location: {
              ...prev.location,
              formattedAddress: loc.formattedAddress || loc.address || apiData?.address || "",
              addressLine1: loc.addressLine1 || "",
              addressLine2: loc.addressLine2 || "",
              area: loc.area || apiData?.area || "",
              city: loc.city || apiData?.city || "",
              state: loc.state || apiData?.state || "",
              pincode: loc.pincode || apiData?.pincode || "",
              landmark: loc.landmark || "",
              latitude: loc.latitude || "",
              longitude: loc.longitude || "",
            }
          }))
          const restoredZoneId = s1.zoneId || apiData?.zoneId || ""
          const restoredLat = Number(loc.latitude)
          const restoredLng = Number(loc.longitude)
          setLocationInZone(
            Boolean(restoredZoneId) &&
              Number.isFinite(restoredLat) &&
              Number.isFinite(restoredLng),
          )

          setStep2(prev => ({
            ...prev,
            menuImages: s2.menuImageUrls || apiData?.menuImages || [],
            profileImage: s2.profileImageUrl || apiData?.profileImage || null,
            cuisines: s2.cuisines || apiData?.cuisines || [],
            estimatedDeliveryTime: s2.estimatedDeliveryTime || apiData?.estimatedDeliveryTime || "",
            openingTime: normalizeTimeValue(s2.openingTime || apiData?.openingTime),
            closingTime: normalizeTimeValue(s2.closingTime || apiData?.closingTime),
            openDays: s2.openDays || apiData?.openDays || [],
            outletTimings: s2.outletTimings || outletTimingsFromLegacy(
              s2.openDays || apiData?.openDays || [],
              s2.openingTime || apiData?.openingTime,
              s2.closingTime || apiData?.closingTime,
            ),
          }))

          setStep3(prev => ({
            ...prev,
            panNumber: s3.pan?.panNumber || apiData?.panNumber || "",
            nameOnPan: s3.pan?.nameOnPan || apiData?.nameOnPan || "",
            panImage: s3.pan?.image || apiData?.panImage || null,
            gstRegistered: s3.gst?.isRegistered ?? apiData?.gstRegistered ?? false,
            gstNumber: s3.gst?.gstNumber || apiData?.gstNumber || "",
            gstLegalName: s3.gst?.legalName || apiData?.gstLegalName || "",
            gstAddress: s3.gst?.address || apiData?.gstAddress || "",
            gstImage: s3.gst?.image || apiData?.gstImage || null,
            fssaiNumber: s3.fssai?.registrationNumber || apiData?.fssaiNumber || "",
            fssaiExpiry: s3.fssai?.expiryDate ? String(s3.fssai.expiryDate).split('T')[0] : (apiData?.fssaiExpiry ? String(apiData.fssaiExpiry).split('T')[0] : ""),
            fssaiImage: s3.fssai?.image || apiData?.fssaiImage || null,
            accountNumber: pay.accountNumber || apiData?.accountNumber || "",
            confirmAccountNumber: pay.accountNumber || apiData?.accountNumber || "",
            ifscCode: normalizeIFSC(pay.ifscCode || apiData?.ifscCode),
            accountHolderName: pay.accountHolderName || apiData?.accountHolderName || "",
            accountType: normalizeAccountTypeValue(pay.accountType || apiData?.accountType),
          }))
        }

        // 3. APPLY LOCAL OVERRIDES (The "Persistence" fix)
        // If localStorage has unsaved changes for this user, apply them over the API/Initial state.
        if (localData) {
          const savedPhone = normalizePhoneDigits(localData.step1?.ownerPhone || "")
          const normalizedCurrent = normalizePhoneDigits(currentPhone)
          
          // Only use local data if it belongs to the same user
          if (savedPhone && normalizedCurrent && savedPhone === normalizedCurrent) {
            debugLog("? Matching local session found. Resuming with unsaved changes.")
            
            if (localData.step1) {
              const mergedStep1 = { ...localData.step1 }
              mergedStep1.restaurantName = sanitizeDraftDisplayValue(mergedStep1.restaurantName)
              mergedStep1.ownerName = sanitizeDraftDisplayValue(mergedStep1.ownerName)
              if (!mergedStep1.dietaryType) {
                mergedStep1.dietaryType = resolveDietaryType(mergedStep1, {})
              }
              setStep1((prev) => ({
                ...prev,
                ...mergedStep1,
                location: { ...prev.location, ...mergedStep1.location },
              }))
            }
            if (localData.step2) {
              setStep2(prev => ({
                ...prev,
                ...localData.step2,
                openingTime: normalizeTimeValue(localData.step2.openingTime),
                closingTime: normalizeTimeValue(localData.step2.closingTime),
                outletTimings: localData.step2.outletTimings || outletTimingsFromLegacy(
                  localData.step2.openDays || [],
                  localData.step2.openingTime,
                  localData.step2.closingTime,
                ),
              }))
            }
            if (localData.step3) {
              setStep3(prev => ({ ...prev, ...localData.step3 }));
            }
          } else if (savedPhone && normalizedCurrent && savedPhone !== normalizedCurrent) {
             debugLog("? Phone mismatch, data belongs to different user. Clearing local cache.")
             clearOnboardingFromLocalStorage()
             if (!isFlutterBridgeAvailable()) {
               await clearAllFilesFromDB()
             }
          }
        }

        // 4. Re-hydrate draft files from IndexedDB (skipped in Flutter WebView —
        // IndexedDB often stalls there and blocked the whole onboarding screen).
        if (!isFlutterBridgeAvailable() && !indexedDbUnavailable) {
          const [prof, pan, gst, fs, ...menuResults] = await Promise.all([
            getFileFromDB("profileImage"),
            getFileFromDB("panImage"),
            getFileFromDB("gstImage"),
            getFileFromDB("fssaiImage"),
            ...Array.from({ length: 10 }, (_, i) => getFileFromDB(`menuImage_${i}`)),
          ])

          if (prof) setStep2((p) => ({ ...p, profileImage: prof }))
          if (pan) setStep3((p) => ({ ...p, panImage: pan }))
          if (gst) setStep3((p) => ({ ...p, gstImage: gst }))
          if (fs) setStep3((p) => ({ ...p, fssaiImage: fs }))

          const restoredMenuImages = menuResults.filter(Boolean)
          if (restoredMenuImages.length) {
            setStep2((p) => ({
              ...p,
              menuImages: [
                ...p.menuImages.filter((im) => !isUploadableFile(im)),
                ...restoredMenuImages,
              ],
            }))
          }
        }

        const savedPhone = normalizePhoneDigits(localData?.step1?.ownerPhone || "")
        const normalizedCurrent = normalizePhoneDigits(currentPhone)
        const hasMatchingLocalSession =
          Boolean(localData) &&
          savedPhone &&
          normalizedCurrent &&
          savedPhone === normalizedCurrent

        // Resolve step from URL, local cache, or server progress (never ahead of allowed step)
        let desiredStep = allowedStep
        if (stepParam) {
          const parsed = parseInt(stepParam, 10)
          if (parsed >= 1 && parsed <= 3) desiredStep = parsed
        } else if (hasMatchingLocalSession && localData?.currentStep) {
          desiredStep = Number(localData.currentStep)
        } else if (progressPayload?.currentStep) {
          desiredStep = Number(progressPayload.currentStep)
        } else if (onboardingData) {
          const suggestedStep = determineStepToShow(onboardingData)
          if (suggestedStep) desiredStep = suggestedStep
        }

        desiredStep = Math.min(allowedStep, Math.max(1, Number(desiredStep) || 1))
        setStep(desiredStep)
        setSearchParams({ step: String(desiredStep) }, { replace: true, state: location.state })

      } catch (err) {
        debugError("Onboarding hydration failed:", err)
      } finally {
        setIsOnboardingHydrated(true)
        setLoading(false)
      }
    }

    loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Run only once on mount — do NOT add searchParams here.

  useEffect(() => {
    if (!verifiedPhoneNumber) return
    setStep1((prev) => ({
      ...prev,
      ownerPhone: normalizePhoneDigits(verifiedPhoneNumber),
    }))
  }, [verifiedPhoneNumber])

  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return undefined

    const updateInset = () => {
      const vv = window.visualViewport
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height))
      setKeyboardInset(inset > 120 ? inset : 0)
    }

    updateInset()
    window.visualViewport.addEventListener("resize", updateInset)
    window.visualViewport.addEventListener("scroll", updateInset)
    return () => {
      window.visualViewport.removeEventListener("resize", updateInset)
      window.visualViewport.removeEventListener("scroll", updateInset)
    }
  }, [])

  // Save to localStorage whenever step data changes
  useEffect(() => {
    if (!isOnboardingHydrated) return
    saveOnboardingToLocalStorage(step1, step2, step3, step)

    // Draft file persistence via IndexedDB — skip in Flutter WebView (unreliable / can stall).
    if (isFlutterBridgeAvailable() || indexedDbUnavailable) return

    const saveFiles = async () => {
      if (step2.profileImage && isUploadableFile(step2.profileImage)) {
        await saveFileToDB("profileImage", step2.profileImage)
      } else if (!step2.profileImage) {
        await deleteFileFromDB("profileImage")
      }
      if (step3.panImage && isUploadableFile(step3.panImage)) {
        await saveFileToDB("panImage", step3.panImage)
      }
      if (step3.gstImage && isUploadableFile(step3.gstImage)) {
        await saveFileToDB("gstImage", step3.gstImage)
      }
      if (step3.fssaiImage && isUploadableFile(step3.fssaiImage)) {
        await saveFileToDB("fssaiImage", step3.fssaiImage)
      }

      await persistMenuImagesToDB(step2.menuImages || [])
    }
    saveFiles()
  }, [isOnboardingHydrated, step1, step2, step3, step])

  useEffect(() => {
    syncOnboardingFileCache(step2, step3)
  }, [step2, step3])

  useEffect(() => {
    return () => {
      previewUrlCacheRef.current.forEach((url) => {
        try {
          URL.revokeObjectURL(url)
        } catch {
          // Ignore revoke errors
        }
      })
      previewUrlCacheRef.current.clear()
    }
  }, [])

  // REMOVED redundancy: The hydration is now handled in a single loadData effect above 
  // to avoid race conditions between localStorage and API data.

  const handleUpload = async (file, folder) => {
    try {
      if (!isUploadableFile(file)) {
        throw new Error("Invalid image file")
      }

      const response = await uploadAPI.uploadMedia(file, { folder })
      const uploadedImage = response?.data?.data

      if (!uploadedImage?.url) {
        throw new Error("Uploaded image URL was not returned")
      }

      return uploadedImage
    } catch (err) {
      // Provide more informative error message for upload failures
      const errorMsg = err?.response?.data?.message || err?.response?.data?.error || err?.message || "Failed to upload image"
      debugError("Upload error:", errorMsg, err)
      throw new Error(`Image upload failed: ${errorMsg}`)
    }
  }

  // Validation functions for each step
  const validateStep1 = () => {
    const errors = []

    if (!step1.restaurantName?.trim()) {
      errors.push("Restaurant name is required")
    }
    if (!step1.dietaryType) {
      errors.push("Please select restaurant type (Veg, Non veg, or Mixed)")
    }
    if (!step1.ownerName?.trim()) {
      errors.push("Owner name is required")
    } else if (!OWNER_NAME_REGEX.test(step1.ownerName.trim())) {
      errors.push("Owner name must contain only letters")
    }
    if (!step1.ownerEmail?.trim()) {
      errors.push("Owner email is required")
    } else if (!EMAIL_REGEX.test(step1.ownerEmail.trim())) {
      errors.push("Please enter a valid email address")
    } else if (step1.ownerEmail.toLowerCase().includes("@gnail.com") || step1.ownerEmail.toLowerCase().includes("@gnil.com")) {
      errors.push("Invalid email domain. Did you mean '@gmail.com'?")
    }
    if (!step1.ownerPhone?.trim()) {
      errors.push("Owner phone number is required")
    } else if (!/^\d{10}$/.test(normalizePhoneDigits(step1.ownerPhone))) {
      errors.push("Owner phone number must be exactly 10 digits")
    }
    if (!step1.primaryContactNumber?.trim()) {
      errors.push("Primary contact number is required")
    } else if (!/^\d{10}$/.test(normalizePhoneDigits(step1.primaryContactNumber))) {
       errors.push("Primary contact number must be exactly 10 digits")
    }
    if (!step1.zoneId?.trim()) {
      errors.push("Please select a service zone first")
    } else if (!locationInZone) {
      errors.push("Pin your restaurant location inside the selected service zone on the map")
    }
    const lat = Number(step1.location?.latitude)
    const lng = Number(step1.location?.longitude)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      errors.push("Please select your restaurant location on the map")
    }
    if (!step1.location?.area?.trim()) {
      errors.push("Area/Sector/Locality is required")
    }
    if (!step1.location?.city?.trim()) {
      errors.push("City is required")
    }
    if (!step1.location?.pincode?.trim()) {
      errors.push("Pincode is required")
    } else if (!/^\d{6}$/.test(normalizePincode(step1.location.pincode))) {
      errors.push("Pincode must be exactly 6 digits")
    }

    return errors
  }

  const validateStep2 = () => {
    const errors = []

    if (!step2.cuisines || step2.cuisines.length === 0) {
      errors.push("Select at least one cuisine")
    }

    // Check menu images - must have at least one File or existing URL
    const hasMenuImages = step2.menuImages && step2.menuImages.length > 0
    if (!hasMenuImages) {
      errors.push("At least one menu image is required")
    } else {
      // Verify that menu images are either File objects or have valid URLs
      const validMenuImages = step2.menuImages.filter(img => {
        if (isUploadableFile(img)) return true
        if (img?.url && typeof img.url === 'string') return true
        if (typeof img === 'string' && img.trim()) return true
        return false
      })
      if (validMenuImages.length === 0) {
        errors.push("Please upload at least one valid menu image")
      }
    }

    // Check profile image - must be a File or existing URL
    if (!step2.profileImage) {
      errors.push("Restaurant profile image is required")
    } else {
      // Verify profile image is either a File or has a valid URL
      const isValidProfileImage =
        isUploadableFile(step2.profileImage) ||
        (step2.profileImage?.url && typeof step2.profileImage.url === 'string') ||
        (typeof step2.profileImage === 'string' && step2.profileImage.trim())
      if (!isValidProfileImage) {
        errors.push("Please upload a valid restaurant profile image")
      }
    }

    const openDayCount = DAY_NAMES.filter((day) => step2.outletTimings?.[day]?.isOpen !== false).length
    if (openDayCount === 0) {
      errors.push("Please keep at least one day open")
    }
    for (const day of DAY_NAMES) {
      const slot = step2.outletTimings?.[day]
      if (slot?.isOpen === false) continue
      if (!slot?.openingTime?.trim()) {
        errors.push(`${day}: opening time is required`)
      }
      if (!slot?.closingTime?.trim()) {
        errors.push(`${day}: closing time is required`)
      }
      const openingMinutes = timeStringToMinutes(slot?.openingTime)
      const closingMinutes = timeStringToMinutes(slot?.closingTime)
      if (openingMinutes !== null && closingMinutes !== null) {
        if (openingMinutes === closingMinutes) {
          errors.push(`${day}: opening and closing time cannot be the same`)
        } else if (closingMinutes < openingMinutes) {
          errors.push(`${day}: closing time cannot be before opening time`)
        }
      }
    }
    if (!step2.estimatedDeliveryTime?.trim()) {
      errors.push("Preparation time is required")
    } else if (!/\d/.test(step2.estimatedDeliveryTime)) {
      errors.push("Enter the preparation time in minutes, like 15-20 mins")
    }

    return errors
  }

  const validateStep3 = () => {
    const errors = []

    if (step3.panNumber?.trim() && !PAN_NUMBER_REGEX.test(step3.panNumber.trim().toUpperCase())) {
      errors.push("PAN number must be valid (e.g., ABCDE1234F)")
    }
    // PAN image is optional; validate format only when provided
    if (step3.panImage) {
      const isValidPanImage =
        isUploadableFile(step3.panImage) ||
        (step3.panImage?.url && typeof step3.panImage.url === 'string') ||
        (typeof step3.panImage === 'string' && step3.panImage.trim())
      if (!isValidPanImage) {
        errors.push("Please upload a valid PAN image")
      }
    }

    // Documents are optional; whatever is filled in must still be well formed.
    if (step3.fssaiNumber?.trim() && !FSSAI_NUMBER_REGEX.test(step3.fssaiNumber.trim())) {
      errors.push("FSSAI number must contain exactly 14 digits")
    }
    if (step3.fssaiExpiry?.trim() && step3.fssaiExpiry < getTodayLocalYMD()) {
      errors.push("FSSAI expiry date cannot be in the past")
    }
    const isValidImage = (image) =>
      !image ||
      isUploadableFile(image) ||
      (image?.url && typeof image.url === 'string') ||
      (typeof image === 'string' && image.trim())
    if (!isValidImage(step3.fssaiImage)) {
      errors.push("Please upload a valid FSSAI image")
    }
    if (step3.gstRegistered) {
      if (step3.gstNumber?.trim() && !GST_NUMBER_REGEX.test(step3.gstNumber.trim().toUpperCase())) {
        errors.push("GST number must be a valid 15-character GSTIN")
      }
      if (step3.gstLegalName?.trim() && !GST_LEGAL_NAME_REGEX.test(step3.gstLegalName.trim())) {
        errors.push("GST legal name must contain only letters")
      }
      if (!isValidImage(step3.gstImage)) {
        errors.push("Please upload a valid GST image")
      }
    }

    if (!step3.accountNumber?.trim()) {
      errors.push("Account number is required")
    } else if (!BANK_ACCOUNT_NUMBER_REGEX.test(step3.accountNumber.trim())) {
      errors.push("Account number must contain 9 to 18 digits only")
    }
    if (!step3.confirmAccountNumber?.trim()) {
      errors.push("Please confirm your account number")
    } else if (!BANK_ACCOUNT_NUMBER_REGEX.test(step3.confirmAccountNumber.trim())) {
      errors.push("Confirm account number must contain 9 to 18 digits only")
    }
    if (step3.accountNumber && step3.confirmAccountNumber && step3.accountNumber !== step3.confirmAccountNumber) {
      errors.push("Account number and confirmation do not match")
    }
    if (!step3.ifscCode?.trim()) {
      errors.push("IFSC code is required")
    } else if (!IFSC_CODE_REGEX.test(step3.ifscCode.trim().toUpperCase())) {
      errors.push("IFSC code must contain exactly 11 alphanumeric characters")
    }
    if (!step3.accountHolderName?.trim()) {
      errors.push("Account holder name is required")
    } else if (!ACCOUNT_HOLDER_NAME_REGEX.test(step3.accountHolderName.trim())) {
      errors.push("Account holder name must contain only letters")
    }
    if (!step3.accountType?.trim()) {
      errors.push("Account type is required")
    } else if (!["Saving", "Current"].includes(step3.accountType.trim())) {
      errors.push("Account type must be either Saving or Current")
    }

    return errors
  }

  // Fill dummy data for testing (development mode only)




  const appendStep1ToFormData = (formData) => {
    formData.append("restaurantName", step1.restaurantName || "")
    formData.append("dietaryType", step1.dietaryType || "")
    formData.append(
      "pureVegRestaurant",
      step1.dietaryType === "veg" ? "true" : "false",
    )
    formData.append("ownerName", step1.ownerName || "")
    formData.append("ownerEmail", (step1.ownerEmail || "").trim())
    formData.append("ownerPhone", normalizePhoneDigits(step1.ownerPhone))
    formData.append(
      "primaryContactNumber",
      normalizePhoneDigits(step1.primaryContactNumber),
    )
    formData.append("zoneId", step1.zoneId || "")
    formData.append("addressLine1", step1.location?.addressLine1 || "")
    formData.append("addressLine2", step1.location?.addressLine2 || "")
    formData.append("area", step1.location?.area || "")
    formData.append("city", step1.location?.city || "")
    formData.append("state", step1.location?.state || "")
    formData.append("pincode", step1.location?.pincode || "")
    formData.append("landmark", step1.location?.landmark || "")
    formData.append("formattedAddress", step1.location?.formattedAddress || "")
    formData.append("latitude", String(step1.location?.latitude || ""))
    formData.append("longitude", String(step1.location?.longitude || ""))
  }

  const appendStep2ToFormData = (formData) => {
    formData.append("cuisines", (step2.cuisines || []).join(","))
    formData.append("estimatedDeliveryTime", (step2.estimatedDeliveryTime || "").trim())
    formData.append("outletTimings", JSON.stringify(step2.outletTimings || getDefaultDays()))

    const menuFiles = (step2.menuImages || []).filter((f) => isUploadableFile(f))
    menuFiles.forEach((file) => formData.append("menuImages", file))

    if (isUploadableFile(step2.profileImage)) {
      formData.append("profileImage", step2.profileImage)
    }
  }

  // Admin-managed partner terms: accepted on a last screen before the registration is submitted.
  const [policyOpen, setPolicyOpen] = useState(false)
  const acceptedPolicyRef = useRef(null)

  const appendStep3ToFormData = (formData) => {
    formData.append("panNumber", step3.panNumber || "")
    formData.append("nameOnPan", step3.nameOnPan || "")
    if (isUploadableFile(step3.panImage)) {
      formData.append("panImage", step3.panImage)
    }

    formData.append("gstRegistered", step3.gstRegistered ? "true" : "false")
    if (step3.gstRegistered) {
      formData.append("gstNumber", step3.gstNumber || "")
      formData.append("gstLegalName", step3.gstLegalName || "")
      formData.append("gstAddress", step3.gstAddress || "")
      if (isUploadableFile(step3.gstImage)) {
        formData.append("gstImage", step3.gstImage)
      }
    }

    formData.append("fssaiNumber", step3.fssaiNumber || "")
    formData.append("fssaiExpiry", step3.fssaiExpiry || "")
    if (isUploadableFile(step3.fssaiImage)) {
      formData.append("fssaiImage", step3.fssaiImage)
    }

    formData.append("accountNumber", step3.accountNumber || "")
    formData.append("ifscCode", (step3.ifscCode || "").toUpperCase())
    formData.append("accountHolderName", step3.accountHolderName || "")
    formData.append("accountType", step3.accountType || "")
  }

  const handleNext = async () => {
    setError("")

    // Validate current step before proceeding
    let validationErrors = []
    if (step === 1) {
      validationErrors = validateStep1()
    } else if (step === 2) {
      validationErrors = validateStep2()
    } else if (step === 3) {
      validationErrors = validateStep3()
    }

    if (validationErrors.length > 0) {
      // Surface only the first error so validation proceeds top-to-bottom.
      toast.error(validationErrors[0], {
        duration: 4000,
      })
      debugLog('? Validation failed:', validationErrors)
      return
    }

    setSaving(true)
    try {
      if (step === 1) {
        const formData = new FormData()
        appendStep1ToFormData(formData)
        const res = await restaurantAPI.saveOnboardingStep(1, formData)
        const nextAllowed = Math.min(
          3,
          Math.max(2, Number(res?.data?.data?.onboarding?.currentStep) || 2),
        )
        setMaxAllowedStep(nextAllowed)
        invalidateRestaurantAccessGuardCache()
        goToStep(2, { maxStep: nextAllowed })
        return
      }

      if (step === 2) {
        const formData = new FormData()
        appendStep2ToFormData(formData)
        const res = await restaurantAPI.saveOnboardingStep(2, formData)
        try {
          await restaurantAPI.saveOutletTimings(step2.outletTimings)
        } catch (err) {
          debugWarn("Failed to save outlet timings:", err)
        }
        const nextAllowed = Math.min(
          3,
          Math.max(3, Number(res?.data?.data?.onboarding?.currentStep) || 3),
        )
        setMaxAllowedStep(nextAllowed)
        invalidateRestaurantAccessGuardCache()
        goToStep(3, { maxStep: nextAllowed })
        return
      }

      if (step === 3) {
        if (hasExistingRestaurantProfile) {
          const [
            menuImagesPayload,
            profileImagePayload,
            panImagePayload,
            gstImagePayload,
            fssaiImagePayload,
          ] = await Promise.all([
            resolveMenuImagesForProfileUpdate(step2.menuImages || []),
            resolveImageForProfileUpdate(step2.profileImage, "food/restaurants/profile"),
            resolveImageForProfileUpdate(step3.panImage, "food/restaurants/pan"),
            step3.gstRegistered
              ? resolveImageForProfileUpdate(step3.gstImage, "food/restaurants/gst")
              : Promise.resolve(null),
            resolveImageForProfileUpdate(step3.fssaiImage, "food/restaurants/fssai"),
          ])

          const updatePayload = {
            restaurantName: step1.restaurantName || "",
            dietaryType: step1.dietaryType || "",
            pureVegRestaurant: step1.dietaryType === "veg",
            ownerName: step1.ownerName || "",
            ownerEmail: (step1.ownerEmail || "").trim(),
            ownerPhone: normalizePhoneDigits(step1.ownerPhone),
            primaryContactNumber: normalizePhoneDigits(step1.primaryContactNumber),
            zoneId: step1.zoneId || "",
            location: {
              formattedAddress: step1.location?.formattedAddress || "",
              addressLine1: step1.location?.addressLine1 || "",
              addressLine2: step1.location?.addressLine2 || "",
              area: step1.location?.area || "",
              city: step1.location?.city || "",
              state: step1.location?.state || "",
              pincode: step1.location?.pincode || "",
              landmark: step1.location?.landmark || "",
              latitude: step1.location?.latitude || "",
              longitude: step1.location?.longitude || "",
            },
            cuisines: Array.isArray(step2.cuisines) ? step2.cuisines : [],
            estimatedDeliveryTime: (step2.estimatedDeliveryTime || "").trim(),
            menuImages: menuImagesPayload,
            profileImage: profileImagePayload || "",
            panNumber: step3.panNumber || "",
            nameOnPan: step3.nameOnPan || "",
            panImage: panImagePayload || "",
            gstRegistered: Boolean(step3.gstRegistered),
            gstNumber: step3.gstRegistered ? step3.gstNumber || "" : "",
            gstLegalName: step3.gstRegistered ? step3.gstLegalName || "" : "",
            gstAddress: step3.gstRegistered ? step3.gstAddress || "" : "",
            gstImage: step3.gstRegistered ? (gstImagePayload || "") : "",
            fssaiNumber: step3.fssaiNumber || "",
            fssaiExpiry: step3.fssaiExpiry || "",
            fssaiImage: fssaiImagePayload || "",
            accountNumber: step3.accountNumber || "",
            ifscCode: (step3.ifscCode || "").toUpperCase(),
            accountHolderName: step3.accountHolderName || "",
            accountType: step3.accountType || "",
          }

          await restaurantAPI.updateProfile(updatePayload)
          try {
            await restaurantAPI.saveOutletTimings(step2.outletTimings)
          } catch (err) {
            debugWarn("Failed to save outlet timings:", err)
          }

          clearOnboardingFromLocalStorage()
          clearOnboardingFileCache()
          await clearAllFilesFromDB()

          toast.success("Profile updated successfully", { duration: 4000 })
          navigate("/food/restaurant/explore", { replace: true })
          return
        }

        if (!acceptedPolicyRef.current) {
          setPolicyOpen(true)
          return
        }
        const formData = new FormData()
        appendStep3ToFormData(formData)
        if (acceptedPolicyRef.current.version) {
          formData.append("policyAccepted", "true")
          formData.append("policyVersion", String(acceptedPolicyRef.current.version))
        }
        await restaurantAPI.submitOnboarding(formData)
        try {
          if (plannedOutlets.some((n) => n.trim())) await restaurantAPI.savePlannedOutlets(plannedOutlets.filter((n) => n.trim()))
        } catch (err) {
          debugWarn("Failed to save planned outlets:", err)
        }
        try {
          await restaurantAPI.saveOutletTimings(step2.outletTimings)
        } catch (err) {
          debugWarn("Failed to save outlet timings:", err)
        }

        clearOnboardingFromLocalStorage()
        clearOnboardingFileCache()
        await clearAllFilesFromDB()
        // Drops the cached "onboarding in progress" status, so the guard sees SUBMITTED.
        invalidateRestaurantSession()

        try {
          localStorage.setItem(
            "restaurant_pendingPhone",
            normalizePhoneDigits(step1.ownerPhone),
          )
        } catch {}

        toast.success("Registration submitted. Awaiting admin approval.", {
          duration: 4000,
        })
        navigate("/food/restaurant/pending-verification", {
          replace: true,
          state: {
            phone: normalizePhoneDigits(step1.ownerPhone),
          },
        })
      }
    } catch (err) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        "Failed to save onboarding data"
      if (/partner terms/i.test(msg)) acceptedPolicyRef.current = null // terms changed: ask again
      setError(msg)
    } finally {
      setSaving(false)
    }
  }



  const updateOutletDay = (day, patch) => {
    setStep2((prev) => {
      const outletTimings = {
        ...(prev.outletTimings || getDefaultDays()),
        [day]: {
          ...(prev.outletTimings?.[day] || getDefaultDays()[day]),
          ...patch,
        },
      }
      const legacy = deriveLegacyFromOutletTimings(outletTimings)
      return {
        ...prev,
        outletTimings,
        openDays: legacy.openDays,
        openingTime: legacy.openingTime,
        closingTime: legacy.closingTime,
      }
    })
  }

  const toggleCuisine = (cuisine) => {
    setStep2((prev) => {
      const exists = prev.cuisines.includes(cuisine)
      return {
        ...prev,
        cuisines: exists
          ? prev.cuisines.filter((item) => item !== cuisine)
          : [...prev.cuisines, cuisine],
      }
    })
  }

  const handleStepSelect = (targetStep) => {
    if (targetStep === step) return
    if (targetStep > maxAllowedStep) return
    if (targetStep < step || completedSteps.has(targetStep)) {
      goToStep(targetStep)
    }
  }

  const renderStep1 = () => (
    <div className="rounded-2xl border border-gray-100 bg-white p-3 sm:p-5">
      <OnboardingSection title="Restaurant">
        <OnboardingField label="Restaurant type" required>
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {DIETARY_OPTIONS.map((option) => {
              const selected = step1.dietaryType === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => isEditing && setStep1({ ...step1, dietaryType: option.value })}
                  disabled={!isEditing}
                  className={`flex h-10 sm:h-11 items-center justify-center gap-1.5 sm:gap-2 rounded-xl border-2 px-1.5 sm:px-2 text-[11px] sm:text-xs font-semibold transition-colors ${
                    selected
                      ? "border-primary-orange bg-primary-orange text-white"
                      : "border-gray-200 bg-white text-gray-700"
                  }`}
                >
                  <DietTypeIcon type={option.value} />
                  {option.label}
                </button>
              )
            })}
          </div>
        </OnboardingField>

        <OnboardingField label="Restaurant name" required>
          <div className="flex items-center gap-2">
            {step1.dietaryType ? (
              <DietTypeIcon type={step1.dietaryType} size="lg" />
            ) : null}
            <Input
              value={step1.restaurantName || ""}
              onChange={(e) =>
                setStep1({ ...step1, restaurantName: formatNameToCapital(e.target.value) })
              }
              className={onboardingInputClass}
              placeholder="Name shown to customers"
              disabled={!isEditing}
            />
          </div>
        </OnboardingField>
      </OnboardingSection>

      <div className="my-3 h-px bg-gray-100 sm:my-5" />

      <OnboardingSection title="Owner">
        <OnboardingField label="Full name" required>
          <Input
            value={step1.ownerName || ""}
            onChange={(e) =>
              setStep1({
                ...step1,
                ownerName: formatNameToCapital(e.target.value.replace(/[^A-Za-z ]/g, "")),
              })
            }
            className={onboardingInputClass}
            placeholder="Owner name"
            disabled={!isEditing}
          />
        </OnboardingField>
        <OnboardingField label="Email" required>
          <Input
            type="email"
            value={step1.ownerEmail || ""}
            onChange={(e) => setStep1({ ...step1, ownerEmail: normalizeEmail(e.target.value) })}
            className={onboardingInputClass}
            placeholder="email@example.com"
            disabled={!isEditing}
          />
        </OnboardingField>
        <OnboardingField label="Phone" required>
          <Input
            value={normalizePhoneDigits(step1.ownerPhone || "")}
            onChange={(e) => {
              setStep1({ ...step1, ownerPhone: normalizePhoneDigits(e.target.value) })
            }}
            onPaste={(e) => {
              e.preventDefault()
              setStep1({
                ...step1,
                ownerPhone: normalizePhoneDigits(e.clipboardData.getData("text")),
              })
            }}
            inputMode="tel"
            autoComplete="tel"
            readOnly={Boolean(verifiedPhoneNumber)}
            className={onboardingInputClass}
            placeholder="10-digit mobile"
            disabled={!isEditing}
          />
        </OnboardingField>
      </OnboardingSection>

      <div className="my-3 h-px bg-gray-100 sm:my-5" />

      <OnboardingSection title="Location">
        <OnboardingField label="Contact number" required>
          <Input
            value={normalizePhoneDigits(step1.primaryContactNumber || "")}
            onChange={(e) => {
              setStep1({ ...step1, primaryContactNumber: normalizePhoneDigits(e.target.value) })
            }}
            onKeyDown={(e) => {
              const allowed = ["Backspace", "Delete", "ArrowLeft", "ArrowRight", "Tab", "Enter"]
              if (!allowed.includes(e.key) && !/^\d$/.test(e.key)) e.preventDefault()
              if (/^\d$/.test(e.key) && normalizePhoneDigits(step1.primaryContactNumber || "").length >= 10) {
                e.preventDefault()
              }
            }}
            onPaste={(e) => {
              e.preventDefault()
              setStep1({
                ...step1,
                primaryContactNumber: normalizePhoneDigits(e.clipboardData.getData("text")),
              })
            }}
            inputMode="tel"
            className={onboardingInputClass}
            placeholder="Restaurant contact"
            disabled={!isEditing}
          />
        </OnboardingField>

        <OnboardingField label="Restaurant location" required>
          <RestaurantLocationMapPicker
            disabled={!isEditing}
            value={{
              zoneId: step1.zoneId,
              location: step1.location,
            }}
            onChange={({ zoneId, isInZone, location }) => {
              setLocationInZone(Boolean(isInZone))
              const hasPin =
                Number.isFinite(Number(location?.latitude)) &&
                Number.isFinite(Number(location?.longitude))
              setStep1((prev) => ({
                ...prev,
                zoneId: zoneId || "",
                location: {
                  ...prev.location,
                  formattedAddress: hasPin
                    ? location?.formattedAddress || ""
                    : "",
                  addressLine1: hasPin
                    ? location?.addressLine1 || location?.formattedAddress || ""
                    : "",
                  area: hasPin ? location?.area || "" : "",
                  city: location?.city || prev.location?.city || "",
                  state: hasPin ? location?.state || "" : "",
                  pincode: hasPin ? location?.pincode || "" : "",
                  latitude: hasPin ? location?.latitude : "",
                  longitude: hasPin ? location?.longitude : "",
                },
              }))
            }}
          />
        </OnboardingField>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4">
          <OnboardingField label="Area" required className="sm:col-span-2">
            <Input
              value={step1.location?.area || ""}
              onChange={(e) =>
                setStep1({
                  ...step1,
                  location: { ...step1.location, area: e.target.value },
                })
              }
              className={onboardingInputClass}
              placeholder="Locality"
              disabled={!isEditing}
            />
          </OnboardingField>
          <OnboardingField label="City" required>
            <Input
              value={step1.location?.city || ""}
              readOnly={Boolean(step1.zoneId)}
              onChange={(e) =>
                setStep1({
                  ...step1,
                  location: { ...step1.location, city: e.target.value },
                })
              }
              className={`${onboardingInputClass}${step1.zoneId ? " bg-gray-50" : ""}`}
              placeholder={step1.zoneId ? "Set from selected zone" : "City"}
              disabled={!isEditing}
            />
          </OnboardingField>
          <OnboardingField label="Pincode" required>
            <Input
              value={step1.location?.pincode || ""}
              onChange={(e) =>
                setStep1({
                  ...step1,
                  location: { ...step1.location, pincode: normalizePincode(e.target.value) },
                })
              }
              className={onboardingInputClass}
              placeholder="Pincode"
              disabled={!isEditing}
            />
          </OnboardingField>
          <OnboardingField label="State" className="sm:col-span-2">
            <Input
              value={step1.location?.state || ""}
              onChange={(e) =>
                setStep1({
                  ...step1,
                  location: { ...step1.location, state: e.target.value },
                })
              }
              className={onboardingInputClass}
              placeholder="State"
              disabled={!isEditing}
            />
          </OnboardingField>
        </div>
      </OnboardingSection>
    </div>
  )


  const renderStep2 = () => (
    <div className="rounded-2xl border border-gray-100 bg-white p-3 sm:p-5">
      <OnboardingSection title="Menu & photos">
        <OnboardingField label="Menu images" required>
        <div className="space-y-2">
          <div className="mt-1 border border-dashed border-gray-300 rounded-md bg-gray-50/70 px-4 py-3 flex items-center justify-between flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-md bg-white flex items-center justify-center">
                <ImageIcon className="w-5 h-5 text-gray-700" />
              </div>
              <div className="flex flex-col">
                <span className="text-xs font-medium text-gray-900">Upload menu images</span>
                <span className="text-[11px] text-gray-500">
                  JPG, PNG, WebP ? You can select multiple files
                </span>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              className="w-full text-xs"
              onClick={() =>
                openImageSourcePicker({
                  title: "Add menu image",
                  fileNamePrefix: "menu-image",
                  fallbackInputRef: menuImagesInputRef,
                  onSelectFile: (file) => handleMenuImagesSelected(file ? [file] : []),
                })
              }
            >
              <Upload className="w-4 h-4 mr-1.5" />
              Upload
            </Button>
            <input
              id="menuImagesInput"
              type="file"
              multiple
              accept={LOCAL_IMAGE_FILE_ACCEPT}
              className="hidden"
              ref={menuImagesInputRef}
              onChange={(e) => {
                const files = Array.from(e.target.files || [])
                if (!files.length) return
                debugLog('?? Menu images selected:', files.length, 'files')
                handleMenuImagesSelected(files)
                // Reset input to allow selecting same file again
                e.target.value = ''
              }}
            />
          </div>

          {/* Menu image previews */}
          {!!step2.menuImages.length && (
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
              {step2.menuImages.map((file, idx) => {
                // Handle both File objects and URL objects
                let imageUrl = null
                let imageName = `Image ${idx + 1}`

                if (isUploadableFile(file)) {
                  imageUrl = getPreviewImageUrl(file)
                  imageName = file.name || imageName
                } else if (file?.url) {
                  // If it's an object with url property (from backend)
                  imageUrl = file.url
                  imageName = file.name || `Image ${idx + 1}`
                } else if (typeof file === 'string') {
                  // If it's a direct URL string
                  imageUrl = file
                }

                return (
                  <div
                    key={idx}
                    className="relative aspect-4/5 rounded-md overflow-hidden bg-gray-100"
                  >
                    <div className="absolute top-1 right-1 z-30">
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          await handleRemoveMenuImage(idx)
                        }}
                        className="bg-red-500 text-white rounded-full p-1 shadow-md hover:bg-red-600 transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    {imageUrl ? (
                      <img
                        src={imageUrl}
                        alt={`Menu ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[11px] text-gray-500 px-2 text-center">
                        Preview unavailable
                      </div>
                    )}
                    <div className="absolute bottom-0 inset-x-0 bg-emerald-950/55 px-2 py-1">
                      <p className="text-[10px] text-white truncate">
                        {imageName}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        </OnboardingField>

        {/* Profile image */}
        <div className="space-y-2">
          <Label className="text-xs font-medium text-gray-700">Restaurant profile image</Label>
          <div className="flex items-center gap-4">
            <div className="relative">
              <div className="h-16 w-16 rounded-full bg-gray-100 flex items-center justify-center overflow-hidden border border-gray-200">
                {step2.profileImage ? (
                  (() => {
                    const imageSrc = getPreviewImageUrl(step2.profileImage)

                    return imageSrc ? (
                      <img
                        src={imageSrc}
                        alt="Restaurant profile"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-gray-500" />
                    );
                  })()
                ) : (
                  <ImageIcon className="w-6 h-6 text-gray-500" />
                )}
              </div>
              {step2.profileImage && (
                <button
                  type="button"
                  onClick={async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    await handleRemoveProfileImage()
                  }}
                  className="absolute -top-1 -right-1 bg-red-500 text-white rounded-full p-1 shadow-md hover:bg-red-600 transition-colors z-10"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="flex-1 flex-col flex items-center justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-xs font-medium text-gray-900">Upload profile image</span>
                <span className="text-[11px] text-gray-500">
                  This will be shown on your listing card and restaurant page.
                </span>
              </div>

            </div>

          </div>
          <Button
            type="button"
            variant="outline"
            className="w-full text-xs"
            onClick={() =>
              openImageSourcePicker({
                title: "Upload profile image",
                fileNamePrefix: "profile-image",
                fallbackInputRef: profileImageInputRef,
                onSelectFile: handleProfileImageSelected,
              })
            }
          >
            <Upload className="w-4 h-4 mr-1.5" />
            Upload
          </Button>
          <input
            id="profileImageInput"
            type="file"
            accept={LOCAL_IMAGE_FILE_ACCEPT}
            className="hidden"
            ref={profileImageInputRef}
            onChange={(e) => {
              const file = e.target.files?.[0] || null
              if (file) {
                debugLog('?? Profile image selected:', file.name)
                handleProfileImageSelected(file)
              }
              // Reset input to allow selecting same file again
              e.target.value = ''
            }}
          />
        </div>
      </OnboardingSection>

      <div className="my-3 h-px bg-gray-100 sm:my-5" />

      <OnboardingSection title="Cuisines">
        <div className="flex flex-wrap gap-2">
          {CUISINE_OPTIONS.map((cuisine) => {
            const selected = step2.cuisines.includes(cuisine)
            return (
              <button
                key={cuisine}
                type="button"
                disabled={!isEditing}
                onClick={() => toggleCuisine(cuisine)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                  selected
                    ? "bg-primary-orange text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-primary-orange/10 hover:text-primary-orange"
                } ${!isEditing ? "opacity-70 cursor-not-allowed" : ""}`}
              >
                {cuisine}
              </button>
            )
          })}
        </div>
        {step2.cuisines.length > 0 && (
          <p className="text-[11px] font-medium text-primary-orange">
            {step2.cuisines.length} cuisine{step2.cuisines.length === 1 ? "" : "s"} selected
          </p>
        )}
      </OnboardingSection>

      <div className="my-3 h-px bg-gray-100 sm:my-5" />

      <OnboardingSection title="Timings & hours">
        <div className="space-y-3">
          <Label className="text-xs text-gray-700">Weekly outlet timings</Label>
          <p className="text-[11px] text-gray-500">
            Set opening and closing hours for each day.
          </p>
          <div className="space-y-2">
            {DAY_NAMES.map((day) => {
              const slot = step2.outletTimings?.[day] || getDefaultDays()[day]
              const isOpen = slot?.isOpen !== false
              return (
                <div key={day} className="rounded-xl border border-gray-100 bg-gray-50/60 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-gray-900">{day}</span>
                    <button
                      type="button"
                      disabled={!isEditing}
                      onClick={() => updateOutletDay(day, { isOpen: !isOpen })}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                        isOpen ? "bg-primary-orange text-white" : "bg-gray-200 text-gray-700"
                      } ${!isEditing ? "opacity-70 cursor-not-allowed" : ""}`}
                    >
                      {isOpen ? "Open" : "Closed"}
                    </button>
                  </div>
                  {isOpen ? (
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <TimeSelector
                        label="Opens"
                        value={slot.openingTime || ""}
                        onChange={(val) => {
                          updateOutletDay(day, { openingTime: normalizeTimeValue(val) || "" })
                        }}
                      />
                      <TimeSelector
                        label="Closes"
                        value={slot.closingTime || ""}
                        onChange={(val) => {
                          updateOutletDay(day, { closingTime: normalizeTimeValue(val) || "" })
                        }}
                      />
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
          <div>
            <Label className="text-xs text-gray-700">Preparation time*</Label>
            <Input
              value={step2.estimatedDeliveryTime || ""}
              onChange={(e) =>
                setStep2((prev) => ({ ...prev, estimatedDeliveryTime: e.target.value }))
              }
              className={onboardingInputClass}
              placeholder="e.g., 15-20 mins"
            />
            <p className="mt-1 text-[11px] text-gray-500">
              How long your kitchen takes to prepare an order. It applies to all your items, and an order not ready by this time shows as delayed.
            </p>
          </div>
        </div>
      </OnboardingSection>
    </div>
  )

  const renderStep3 = () => (
    <div className="rounded-2xl border border-gray-100 bg-white p-3 sm:p-5 space-y-3 sm:space-y-5">
      <OnboardingSection title="PAN details (Optional)">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
          <div>
            <Label className="text-xs text-gray-700">PAN number (Optional)</Label>
            <Input
              value={step3.panNumber || ""}
              onChange={(e) => setStep3({ ...step3, panNumber: normalizePAN(e.target.value) })}
              className={onboardingInputClass}
              placeholder="ABCDE1234F"
            />
          </div>
          <div>
            <Label className="text-xs text-gray-700">PAN Card Holder Name (Optional)</Label>
            <Input
              value={step3.nameOnPan || ""}
              onChange={(e) =>
                setStep3({
                  ...step3,
                  nameOnPan: formatNameToCapital(e.target.value.replace(/[^A-Za-z ]/g, "")),
                })
              }
              className={onboardingInputClass}
            />
          </div>
        </div>
        <div>
          <Label className="text-xs text-gray-700">PAN image (Optional)</Label>
          <Button
            type="button"
            variant="outline"
            className="mt-2 w-full text-xs"
            onClick={() =>
              openImageSourcePicker({
                title: "Upload PAN image",
                fileNamePrefix: "pan-image",
                fallbackInputRef: panImageInputRef,
                onSelectFile: handlePanImageSelected,
              })
            }
          >
            <Upload className="w-4 h-4 mr-1.5" />
            Upload
          </Button>
          <input
            type="file"
            accept={DOCUMENT_ACCEPT}
            className="hidden"
            ref={panImageInputRef}
            onChange={(e) => {
              handlePanImageSelected(e.target.files?.[0] || null)
              e.target.value = ""
            }}
          />
          {step3.panImage && (
            <div className="mt-3 relative aspect-4/3 rounded-md overflow-hidden bg-gray-100">
              {getPreviewImageUrl(step3.panImage) ? (
                <img
                  src={getPreviewImageUrl(step3.panImage)}
                  alt="PAN document"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-gray-500">
                  Preview unavailable
                </div>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setStep3((prev) => ({ ...prev, panImage: null }))
                }}
                className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1 shadow-md hover:bg-red-600 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </OnboardingSection>

      <div className="h-px bg-gray-100" />

      <OnboardingSection title="GST details (Optional)">
        <div className="flex gap-4 items-center text-sm">
          <span className="text-gray-700">GST registered?</span>
          <button
            type="button"
            onClick={() => setStep3({ ...step3, gstRegistered: true })}
            className={`px-3 py-1.5 text-xs rounded-full ${step3.gstRegistered ? "bg-primary-orange text-white" : "bg-gray-100 text-gray-800"
              }`}
          >
            Yes
          </button>
          <button
            type="button"
            onClick={() => setStep3({ ...step3, gstRegistered: false })}
            className={`px-3 py-1.5 text-xs rounded-full ${!step3.gstRegistered ? "bg-primary-orange text-white" : "bg-gray-100 text-gray-800"
              }`}
          >
            No
          </button>
        </div>
        <p className="text-xs text-gray-500">Customers pay GST on your food only when you give a GST number. You can add it later too.</p>
        {step3.gstRegistered && (
          <div className="space-y-3">
            <Input
              value={step3.gstNumber || ""}
              onChange={(e) => setStep3({ ...step3, gstNumber: normalizeGST(e.target.value) })}
              className={onboardingInputClass}
              placeholder="GST number (15 characters)"
            />
            <Input
              value={step3.gstLegalName || ""}
              onChange={(e) =>
                setStep3({
                  ...step3,
                  gstLegalName: formatNameToCapital(e.target.value.replace(/[^A-Za-z ]/g, "")),
                })
              }
              className={onboardingInputClass}
              placeholder="Legal name"
            />
            <Input
              value={step3.gstAddress || ""}
              onChange={(e) => setStep3({ ...step3, gstAddress: e.target.value })}
              className={onboardingInputClass}
              placeholder="Registered address"
            />
            <Button
              type="button"
              variant="outline"
              className="w-full text-xs"
              onClick={() =>
                openImageSourcePicker({
                  title: "Upload GST image",
                  fileNamePrefix: "gst-image",
                  fallbackInputRef: gstImageInputRef,
                  onSelectFile: handleGstImageSelected,
                })
              }
            >
              <Upload className="w-4 h-4 mr-1.5" />
              Upload
            </Button>
            <input
              type="file"
              accept={DOCUMENT_ACCEPT}
              className="hidden"
              ref={gstImageInputRef}
              onChange={(e) => {
                handleGstImageSelected(e.target.files?.[0] || null)
                e.target.value = ""
              }}
            />
            {step3.gstImage && (
              <div className="mt-3 relative aspect-4/3 rounded-md overflow-hidden bg-gray-100">
                {getPreviewImageUrl(step3.gstImage) ? (
                  <img
                    src={getPreviewImageUrl(step3.gstImage)}
                    alt="GST document"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-gray-500">
                    Preview unavailable
                  </div>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setStep3((prev) => ({ ...prev, gstImage: null }))
                  }}
                  className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1 shadow-md hover:bg-red-600 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        )}
      </OnboardingSection>

      <div className="h-px bg-gray-100" />

      <OnboardingSection title="FSSAI details (Optional)">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            value={step3.fssaiNumber || ""}
            onChange={(e) =>
              setStep3({ ...step3, fssaiNumber: e.target.value.replace(/\D/g, "").slice(0, 14) })
            }
            className={onboardingInputClass}
            placeholder="FSSAI number (14 digits)"
          />
          <div>
            <Label className="text-xs text-gray-700 mb-1 block">FSSAI expiry date</Label>
            <Popover open={isFssaiCalendarOpen} onOpenChange={setIsFssaiCalendarOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  onClick={() => setIsFssaiCalendarOpen(true)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-md bg-white text-sm text-left flex items-center justify-between hover:bg-gray-50"
                >
                  <span className={step3.fssaiExpiry ? "text-gray-900" : "text-gray-500"}>
                    {step3.fssaiExpiry
                      ? parseLocalYMDDate(step3.fssaiExpiry)?.toLocaleDateString("en-US", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })
                      : "Select expiry date"}
                  </span>
                  <CalendarIcon className="w-4 h-4 text-gray-500" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 z-100" align="start">
                <div className="bg-white rounded-md shadow-lg border border-gray-200">
                  <Calendar
                    mode="single"
                    selected={parseLocalYMDDate(step3.fssaiExpiry)}
                    disabled={(date) => formatDateToLocalYMD(date) < getTodayLocalYMD()}
                    onSelect={(date) => {
                      if (date && formatDateToLocalYMD(date) >= getTodayLocalYMD()) {
                        const formattedDate = formatDateToLocalYMD(date)
                        setStep3({ ...step3, fssaiExpiry: formattedDate })
                        setIsFssaiCalendarOpen(false)
                      }
                    }}
                    initialFocus
                    classNames={{
                      today: "bg-transparent text-foreground border-none", // Remove today highlight
                    }}
                  />
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          className="w-full text-xs"
          onClick={() =>
            openImageSourcePicker({
              title: "Upload FSSAI image",
              fileNamePrefix: "fssai-image",
              fallbackInputRef: fssaiImageInputRef,
              onSelectFile: handleFssaiImageSelected,
            })
          }
        >
          <Upload className="w-4 h-4 mr-1.5" />
          Upload
        </Button>
        <input
          type="file"
          accept={DOCUMENT_ACCEPT}
          className="hidden"
          ref={fssaiImageInputRef}
          onChange={(e) => {
            handleFssaiImageSelected(e.target.files?.[0] || null)
            e.target.value = ""
          }}
        />
        {step3.fssaiImage && (
          <div className="mt-3 relative aspect-4/3 rounded-md overflow-hidden bg-gray-100">
            {getPreviewImageUrl(step3.fssaiImage) ? (
              <img
                src={getPreviewImageUrl(step3.fssaiImage)}
                alt="FSSAI document"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-gray-500">
                Preview unavailable
              </div>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setStep3((prev) => ({ ...prev, fssaiImage: null }))
              }}
              className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1 shadow-md hover:bg-red-600 transition-colors"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </OnboardingSection>

      <div className="h-px bg-gray-100" />

      <OnboardingSection title="Bank account">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
          <Input
            value={step3.accountNumber || ""}
            onChange={(e) => setStep3({ ...step3, accountNumber: normalizeBankAcc(e.target.value) })}
            className={onboardingInputClass}
            placeholder="Account number"
          />
          <Input
            value={step3.confirmAccountNumber || ""}
            onChange={(e) => setStep3({ ...step3, confirmAccountNumber: normalizeBankAcc(e.target.value) })}
            className={onboardingInputClass}
            placeholder="Re-enter account number"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
          <Input
            value={step3.ifscCode || ""}
            onChange={(e) => setStep3({ ...step3, ifscCode: normalizeIFSC(e.target.value) })}
            className={onboardingInputClass}
            placeholder="IFSC code"
          />
          <Select
            value={step3.accountType || ""}
            onValueChange={(value) => setStep3({ ...step3, accountType: value })}
          >
            <SelectTrigger className={onboardingInputClass}>
              <SelectValue placeholder="Select account type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Saving">Saving</SelectItem>
              <SelectItem value="Current">Current</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Input
          value={step3.accountHolderName || ""}
          onChange={(e) =>
            setStep3({
              ...step3,
              accountHolderName: formatNameToCapital(e.target.value.replace(/[^A-Za-z ]/g, "")),
            })
          }
          className={onboardingInputClass}
          placeholder="Account holder name"
        />
      </OnboardingSection>

      <OnboardingSection title="Other outlets (Optional)">
        <p className="text-[11px] text-gray-500 mb-2">Have more outlets with the same owner, bank and documents? Add their names. You log in once with this phone and manage all outlets in one panel; they are created when this restaurant is approved.</p>
        {plannedOutlets.map((name, i) => (
          <div key={i} className="mb-2 flex gap-2">
            <Input
              value={name}
              onChange={(e) => setPlannedOutlets((p) => p.map((n, x) => (x === i ? e.target.value : n)))}
              className={onboardingInputClass}
              placeholder="Outlet name"
            />
            <button type="button" onClick={() => setPlannedOutlets((p) => p.filter((_, x) => x !== i))} className="px-3 text-xs font-bold text-red-600">Remove</button>
          </div>
        ))}
        <button type="button" onClick={() => setPlannedOutlets((p) => [...p, ""])} className="text-xs font-bold text-black underline">+ Add an outlet</button>
      </OnboardingSection>
    </div>
  )

  const renderStep = () => {
    if (step === 1) return renderStep1()
    if (step === 2) return renderStep2()
    return renderStep3()
  }

  return (
    <LocalizationProvider dateAdapter={AdapterDateFns}>
      <OnboardingShell
        step={step}
        completedSteps={completedSteps}
        loading={loading}
        saving={saving}
        isEditing={isEditing}
        isLoggingOut={isLoggingOut}
        keyboardInset={keyboardInset}
        error={error}
        onLogout={handleLogout}
        onBack={() => goToStep(step - 1)}
        onContinue={handleNext}
        continueDisabled={!isCurrentStepValid}
        onClose={() => navigate("/food/restaurant/explore")}
        onEdit={() => setIsEditing(true)}
        onStepSelect={handleStepSelect}
      >
        {rejectionNotice ? (
          <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 sm:mb-4 sm:px-4 sm:py-3">
            <p className="font-semibold">Previous registration was rejected</p>
            <p className="mt-1 text-xs leading-relaxed text-red-700">{rejectionNotice}</p>
          </div>
        ) : null}
        {renderStep()}
      </OnboardingShell>

      <PartnerPolicyGate
        audience="restaurant"
        contextModule="restaurant"
        open={policyOpen}
        onClose={() => setPolicyOpen(false)}
        onAccept={(acceptance) => {
          acceptedPolicyRef.current = acceptance || { version: 0 }
          setPolicyOpen(false)
          handleNext()
        }}
      />

      <ImageSourcePicker
        isOpen={sourcePicker.isOpen}
        onClose={closeImageSourcePicker}
        onFileSelect={sourcePicker.onSelectFile}
        title={sourcePicker.title}
        fileNamePrefix={sourcePicker.fileNamePrefix}
        galleryInputRef={sourcePicker.fallbackInputRef}
      />
    </LocalizationProvider>
  )
}




