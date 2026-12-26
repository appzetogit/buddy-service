import { useState, useRef, useEffect } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { Picker } from "./GroupOutletsModal"
import { Building2, Upload, X, Image as ImageIcon, CheckCircle2, Loader2 } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@food/components/ui/dialog"
import { Input } from "@food/components/ui/input"
import { Label } from "@food/components/ui/label"
import { Button } from "@food/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@food/components/ui/select"
import { adminAPI, uploadAPI } from "@food/api"
import { toast } from "sonner"
import OutletTimingsEditor from "@food/components/admin/OutletTimingsEditor"
import RestaurantLocationMapPicker from "@food/components/restaurant/onboarding/RestaurantLocationMapPicker"
import OnboardingProgress from "@food/components/restaurant/onboarding/OnboardingProgress"
import { CUISINE_OPTIONS, ONBOARDING_STEPS } from "@food/components/restaurant/onboarding/onboardingSteps"
import { DAY_NAMES, getDefaultDays } from "@food/utils/outletTimingsUtils"
import { EMAIL_REGEX } from "@/shared/utils/emailValidation"
import { invalidateApprovedRestaurantsCache } from "@food/utils/adminRestaurantCache"
const debugLog = (...args) => {}
const debugWarn = (...args) => { console.warn(...args) }
const debugError = (...args) => { console.error(...args) }

const ESTIMATED_DELIVERY_TIME_OPTIONS = [
  "10-15 min",
  "15-20 min",
  "20-25 min",
  "25-30 min",
  "30-35 min",
  "35-40 min",
  "40-45 min",
  "45-50 min",
]

const PHONE_REGEX = /^\d{10}$/
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/
const FSSAI_REGEX = /^\d{14}$/
const ACCOUNT_NUMBER_REGEX = /^\d{9,18}$/
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/
const GST_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const NAME_REGEX = /^[A-Za-z][A-Za-z\s.'-]*$/
const sanitizeDigits = (value = "") => value.replace(/\D/g, "")
const sanitizePan = (value = "") => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10)
const sanitizeFssai = (value = "") => value.replace(/\D/g, "").slice(0, 14)
const sanitizeIfsc = (value = "") => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 11)
const sanitizeGst = (value = "") => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15)
const normalizeName = (value = "") => value.replace(/\s+/g, " ").trimStart()
const normalizePincode = (value = "") => sanitizeDigits(value).slice(0, 6)
const hasLetters = (value = "") => /[A-Za-z]/.test(value)
const getTodayLocalYMD = () => new Date().toISOString().split("T")[0]
const timeStringToMinutes = (value = "") => {
  const raw = String(value || "").trim()
  if (!/^\d{2}:\d{2}$/.test(raw)) return null
  const [hours, minutes] = raw.split(":").map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return hours * 60 + minutes
}
const getStoredFileLabel = (value) => {
  if (!value) return ""
  if (value instanceof File) return value.name
  if (typeof value === "string") return value.split("/").pop() || "Uploaded document"
  if (value?.url) return value.url.split("/").pop() || "Uploaded document"
  return "Uploaded document"
}
const getStoredImageSrc = (value) => {
  if (!value) return ""
  if (value instanceof File) return URL.createObjectURL(value)
  if (typeof value === "string") return value
  if (value?.url) return value.url
  return ""
}
// A picture the server can read (an Excel/Word file renamed or picked via "All files" is not one).
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|bmp)$/i
const isImageFile = (f) => Boolean(f) && (String(f.type || "").startsWith("image/") || (!f.type && IMAGE_EXT.test(String(f.name || ""))))
const isImageOrPdfFile = (f) => isImageFile(f) || String(f?.type || "") === "application/pdf" || /\.pdf$/i.test(String(f?.name || ""))
const splitImages = (files) => {
  const ok = []
  const rejected = []
  for (const f of files) (isImageFile(f) ? ok : rejected).push(f)
  if (rejected.length) {
    toast.error(`${rejected.map((f) => f.name || "file").join(", ")}: only pictures (JPG, PNG, WebP) can be added here.`)
  }
  return ok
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

const ADMIN_ADD_STORAGE_KEY = "admin_add_restaurant_form_data"
const ADMIN_ADD_FILES_DB = "AdminAddRestaurantFiles"
const ADMIN_ADD_FILES_STORE = "files"
const MAX_MENU_FILES = 10

const openAdminAddFilesDB = () =>
  new Promise((resolve, reject) => {
    try {
      const request = indexedDB.open(ADMIN_ADD_FILES_DB, 1)
      request.onupgradeneeded = (e) => {
        const db = e.target.result
        if (!db.objectStoreNames.contains(ADMIN_ADD_FILES_STORE)) {
          db.createObjectStore(ADMIN_ADD_FILES_STORE)
        }
      }
      request.onsuccess = (e) => resolve(e.target.result)
      request.onerror = (e) => reject(e.target.error)
    } catch (err) {
      reject(err)
    }
  })

const saveFileToDB = async (key, file) => {
  if (!isUploadableFile(file)) return
  try {
    const db = await openAdminAddFilesDB()
    const tx = db.transaction(ADMIN_ADD_FILES_STORE, "readwrite")
    tx.objectStore(ADMIN_ADD_FILES_STORE).put(file, key)
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => reject(tx.error || new Error("IndexedDB write failed"))
      tx.onabort = () => reject(tx.error || new Error("IndexedDB write aborted"))
    })
  } catch (err) {
    debugError("Failed to persist file in IndexedDB:", err)
  }
}

const getFileFromDB = async (key) => {
  try {
    const db = await openAdminAddFilesDB()
    const tx = db.transaction(ADMIN_ADD_FILES_STORE, "readonly")
    const request = tx.objectStore(ADMIN_ADD_FILES_STORE).get(key)
    return new Promise((resolve) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

const deleteFileFromDB = async (key) => {
  try {
    const db = await openAdminAddFilesDB()
    const tx = db.transaction(ADMIN_ADD_FILES_STORE, "readwrite")
    tx.objectStore(ADMIN_ADD_FILES_STORE).delete(key)
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => reject(tx.error || new Error("IndexedDB delete failed"))
      tx.onabort = () => reject(tx.error || new Error("IndexedDB delete aborted"))
    })
  } catch (err) {
    debugError("Failed to delete file from IndexedDB:", err)
  }
}

const clearAllFilesFromDB = async () => {
  try {
    const db = await openAdminAddFilesDB()
    const tx = db.transaction(ADMIN_ADD_FILES_STORE, "readwrite")
    tx.objectStore(ADMIN_ADD_FILES_STORE).clear()
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => reject(tx.error || new Error("IndexedDB clear failed"))
      tx.onabort = () => reject(tx.error || new Error("IndexedDB clear aborted"))
    })
  } catch (err) {
    debugError("Failed to clear IndexedDB files:", err)
  }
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

export default function AddRestaurant() {
  const navigate = useNavigate()
  const [step, setStep] = useState(1)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showSuccessDialog, setShowSuccessDialog] = useState(false)
  const [formErrors, setFormErrors] = useState({})
  const [isHydrated, setIsHydrated] = useState(false)
  const [searchParams] = useSearchParams()
  // Outlet of an existing restaurant (optional): shares that owner's login phone, so phone/email checks are skipped.
  const [outletOf, setOutletOf] = useState([])
  const chooseMain = (list) => {
    const r = list[list.length - 1]
    setOutletOf(r ? [r] : [])
    if (!r) {
      setPhoneAvailability("idle"); setEmailAvailability("idle")
      return
    }
    setStep1((prev) => ({
      ...prev,
      ownerName: r.ownerName || prev.ownerName,
      ownerPhone: String(r.ownerPhone || "").replace(/\D/g, "").slice(-10) || prev.ownerPhone,
      ownerEmail: r.ownerEmail || prev.ownerEmail || "outlet@owner.local",
      primaryContactNumber: prev.primaryContactNumber || String(r.ownerPhone || "").replace(/\D/g, "").slice(-10),
      zoneId: prev.zoneId || String(r.zoneId?._id || r.zoneId || ""),
    }))
    setPhoneAvailability("available"); setEmailAvailability("available")
  }
  useEffect(() => {
    const id = searchParams.get("outletOf")
    if (!id) return
    adminAPI.getRestaurantById(id).then((res) => {
      const r = res?.data?.data?.restaurant || res?.data?.data || res?.data
      const rid = r?._id || r?.id
      if (rid) chooseMain([{ ...r, _id: rid, restaurantName: r.restaurantName || r.name }])
      else toast.error("Could not load the main restaurant")
    }).catch(() => toast.error("Could not load the main restaurant"))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [phoneAvailability, setPhoneAvailability] = useState("idle")
  const [emailAvailability, setEmailAvailability] = useState("idle")
  const [locationInZone, setLocationInZone] = useState(false)

  // Step 1: Basic Info
  const [step1, setStep1] = useState({
    restaurantName: "",
    dietaryType: null,
    ownerName: "",
    ownerEmail: "",
    ownerPhone: "",
    primaryContactNumber: "",
    zoneId: "",
    location: {
      addressLine1: "",
      addressLine2: "",
      area: "",
      city: "",
      state: "",
      pincode: "",
      landmark: "",
      formattedAddress: "",
      latitude: "",
      longitude: "",
    },
  })

  // Step 2: Images & Operational
  const [step2, setStep2] = useState({
    menuImages: [],
    profileImage: null,
    cuisines: [],
    estimatedDeliveryTime: "",
    outletTimings: getDefaultDays(),
  })

  // Step 3: Documents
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

  const mainContentRef = useRef(null)

  const clearPersistedFormData = async () => {
    try {
      localStorage.removeItem(ADMIN_ADD_STORAGE_KEY)
    } catch (err) {
      debugError("Failed to clear localStorage form cache:", err)
    }
    await clearAllFilesFromDB()
  }

  useEffect(() => {
    let cancelled = false

    const restoreFormData = async () => {
      try {
        const storedRaw = localStorage.getItem(ADMIN_ADD_STORAGE_KEY)
        if (storedRaw) {
          const parsed = JSON.parse(storedRaw)
          const safeStep = Math.min(Math.max(Number(parsed?.step) || 1, 1), 3)
          if (!cancelled) setStep(safeStep)
          if (parsed?.step1 && !cancelled) {
            setStep1((prev) => ({ ...prev, ...parsed.step1, location: { ...prev.location, ...(parsed.step1.location || {}) } }))
          }
          if (parsed?.step2 && !cancelled) {
            setStep2((prev) => ({ ...prev, ...parsed.step2 }))
          }
          if (parsed?.step3 && !cancelled) {
            setStep3((prev) => ({ ...prev, ...parsed.step3 }))
          }
        }

        const [profileImage, panImage, gstImage, fssaiImage] = await Promise.all([
          getFileFromDB("profileImage"),
          getFileFromDB("panImage"),
          getFileFromDB("gstImage"),
          getFileFromDB("fssaiImage"),
        ])
        const menuFilePromises = Array.from({ length: MAX_MENU_FILES }, (_, i) => getFileFromDB(`menuImage_${i}`))
        const menuFilesFromDB = (await Promise.all(menuFilePromises)).filter((f) => f && isImageFile(f))

        if (!cancelled) {
          if (profileImage && isImageFile(profileImage)) setStep2((prev) => ({ ...prev, profileImage }))
          if (menuFilesFromDB.length) {
            setStep2((prev) => ({ ...prev, menuImages: [...(prev.menuImages || []), ...menuFilesFromDB] }))
          }
          if (panImage) setStep3((prev) => ({ ...prev, panImage }))
          if (gstImage) setStep3((prev) => ({ ...prev, gstImage }))
          if (fssaiImage) setStep3((prev) => ({ ...prev, fssaiImage }))
        }
      } catch (err) {
        debugError("Failed to restore admin add form data:", err)
      } finally {
        if (!cancelled) setIsHydrated(true)
      }
    }

    restoreFormData()

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!isHydrated) return
    try {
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

      localStorage.setItem(
        ADMIN_ADD_STORAGE_KEY,
        JSON.stringify({
          step,
          step1,
          step2: serializableStep2,
          step3: serializableStep3,
          timestamp: Date.now(),
        })
      )
    } catch (err) {
      debugError("Failed to persist admin add form data:", err)
    }
  }, [isHydrated, step, step1, step2, step3])

  useEffect(() => {
    if (!isHydrated) return
    const uploadableMenuFiles = (step2.menuImages || []).filter((img) => isUploadableFile(img)).slice(0, MAX_MENU_FILES)
    uploadableMenuFiles.forEach((file, idx) => {
      void saveFileToDB(`menuImage_${idx}`, file)
    })
    for (let i = uploadableMenuFiles.length; i < MAX_MENU_FILES; i += 1) {
      void deleteFileFromDB(`menuImage_${i}`)
    }
  }, [isHydrated, step2.menuImages])

  useEffect(() => {
    if (!isHydrated) return
    if (isUploadableFile(step2.profileImage)) {
      void saveFileToDB("profileImage", step2.profileImage)
    } else {
      void deleteFileFromDB("profileImage")
    }
  }, [isHydrated, step2.profileImage])

  useEffect(() => {
    if (!isHydrated) return
    if (isUploadableFile(step3.panImage)) {
      void saveFileToDB("panImage", step3.panImage)
    } else {
      void deleteFileFromDB("panImage")
    }
  }, [isHydrated, step3.panImage])

  useEffect(() => {
    if (!isHydrated) return
    if (isUploadableFile(step3.gstImage)) {
      void saveFileToDB("gstImage", step3.gstImage)
    } else {
      void deleteFileFromDB("gstImage")
    }
  }, [isHydrated, step3.gstImage])

  useEffect(() => {
    if (!isHydrated) return
    if (isUploadableFile(step3.fssaiImage)) {
      void saveFileToDB("fssaiImage", step3.fssaiImage)
    } else {
      void deleteFileFromDB("fssaiImage")
    }
  }, [isHydrated, step3.fssaiImage])

  // Keep UX consistent: each step opens from top after Next/Back.
  useEffect(() => {
    const contentEl = mainContentRef.current
    if (contentEl?.scrollTo) contentEl.scrollTo({ top: 0, behavior: "auto" })
    if (typeof window !== "undefined" && window.scrollTo) window.scrollTo({ top: 0, behavior: "auto" })
    if (typeof document !== "undefined") {
      if (document.documentElement) document.documentElement.scrollTop = 0
      if (document.body) document.body.scrollTop = 0
    }
  }, [step])

  // Upload handler for images
  const handleUpload = async (file, folder) => {
    try {
      const res = await uploadAPI.uploadMedia(file, { folder })
      const d = res?.data?.data || res?.data
      return { url: d.url, publicId: d.publicId }
    } catch (err) {
      const errorMsg = err?.response?.data?.message || err?.response?.data?.error || err?.message || "Failed to upload image"
      debugError("Upload error:", errorMsg, err)
      throw new Error(`Image upload failed${file?.name ? ` (${file.name})` : ""}: ${errorMsg}`)
    }
  }

  // Validation functions — aligned with APK restaurant onboarding
  const validateStep1 = () => {
    const errors = []
    if (!step1.restaurantName?.trim()) errors.push("Restaurant name is required")
    if (!step1.dietaryType) errors.push("Please select restaurant type (Veg, Non veg, or Mixed)")
    if (!step1.ownerName?.trim()) errors.push("Owner name is required")
    if (step1.ownerName?.trim() && (!NAME_REGEX.test(step1.ownerName.trim()) || !hasLetters(step1.ownerName))) {
      errors.push("Owner name must contain valid characters")
    }
    if (!step1.ownerEmail?.trim()) errors.push("Owner email is required")
    else if (!EMAIL_REGEX.test(step1.ownerEmail.trim())) errors.push("Please enter a valid email address")
    else if (
      step1.ownerEmail.toLowerCase().includes("@gnail.com") ||
      step1.ownerEmail.toLowerCase().includes("@gnil.com")
    ) {
      errors.push("Invalid email domain. Did you mean '@gmail.com'?")
    }
    if (!step1.ownerPhone?.trim()) errors.push("Owner phone number is required")
    if (step1.ownerPhone?.trim() && !PHONE_REGEX.test(step1.ownerPhone.trim())) errors.push("Owner phone number must be 10 digits")
    if (!step1.primaryContactNumber?.trim()) errors.push("Primary contact number is required")
    if (step1.primaryContactNumber?.trim() && !PHONE_REGEX.test(step1.primaryContactNumber.trim())) {
      errors.push("Primary contact number must be 10 digits")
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
    if (!step1.location?.area?.trim()) errors.push("Area/Sector/Locality is required")
    if (!step1.location?.city?.trim()) errors.push("City is required")
    if (!step1.location?.pincode?.trim()) {
      errors.push("Pincode is required")
    } else if (!/^\d{6}$/.test(normalizePincode(step1.location.pincode))) {
      errors.push("Pincode must be exactly 6 digits")
    }
    return errors
  }

  const validateStep2 = () => {
    const errors = []
    if (!step2.menuImages || step2.menuImages.length === 0) errors.push("At least one menu image is required")
    if (!step2.profileImage) errors.push("Restaurant profile image is required")
    if (!step2.cuisines || step2.cuisines.length === 0) errors.push("Please select at least one cuisine")
    if (!step2.estimatedDeliveryTime?.trim()) errors.push("Preparation time is required")
    const openDayCount = DAY_NAMES.filter((day) => step2.outletTimings?.[day]?.isOpen !== false).length
    if (openDayCount === 0) errors.push("Please keep at least one day open")
    for (const day of DAY_NAMES) {
      const slot = step2.outletTimings?.[day]
      if (slot?.isOpen === false) continue
      if (!slot?.openingTime?.trim()) errors.push(`${day}: opening time is required`)
      if (!slot?.closingTime?.trim()) errors.push(`${day}: closing time is required`)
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
    return errors
  }

  const validateStep3 = () => {
    const errors = []
    if (step3.panNumber?.trim() && !PAN_REGEX.test(step3.panNumber.trim())) errors.push("PAN number must be in valid format")
    if (step3.nameOnPan?.trim() && (!NAME_REGEX.test(step3.nameOnPan.trim()) || !hasLetters(step3.nameOnPan))) {
      errors.push("Name on PAN must contain characters only")
    }
    if (step3.fssaiNumber?.trim() && !FSSAI_REGEX.test(step3.fssaiNumber.trim())) errors.push("FSSAI number must be 14 digits")
    if (step3.fssaiExpiry?.trim() && step3.fssaiExpiry < getTodayLocalYMD()) errors.push("FSSAI expiry date cannot be in the past")
    if (step3.gstRegistered) {
      if (step3.gstNumber?.trim() && !GST_REGEX.test(step3.gstNumber.trim())) errors.push("GST number must be in valid format")
      if (step3.gstLegalName?.trim() && (!NAME_REGEX.test(step3.gstLegalName.trim()) || !hasLetters(step3.gstLegalName))) {
        errors.push("GST legal name must contain characters only")
      }
      if (step3.gstAddress?.trim() && /^\d+$/.test(step3.gstAddress.trim())) {
        errors.push("GST registered address cannot contain only numbers")
      }
    }
    if (!step3.accountNumber?.trim()) errors.push("Account number is required")
    if (step3.accountNumber?.trim() && !ACCOUNT_NUMBER_REGEX.test(step3.accountNumber.trim())) {
      errors.push("Account number must be 9 to 18 digits")
    }
    if (step3.accountNumber !== step3.confirmAccountNumber) errors.push("Account number and confirmation do not match")
    if (!step3.ifscCode?.trim()) errors.push("IFSC code is required")
    if (step3.ifscCode?.trim() && !IFSC_REGEX.test(step3.ifscCode.trim())) errors.push("IFSC code must be in valid format")
    if (!step3.accountHolderName?.trim()) errors.push("Account holder name is required")
    if (step3.accountHolderName?.trim() && (!NAME_REGEX.test(step3.accountHolderName.trim()) || !hasLetters(step3.accountHolderName))) {
      errors.push("Account holder name must contain characters only")
    }
    if (!step3.accountType?.trim()) errors.push("Account type is required")
    if (step3.accountType?.trim() && !["Saving", "Current"].includes(step3.accountType.trim())) errors.push("Account type must be either Saving or Current")
    return errors
  }

  const handleNext = () => {
    setFormErrors({})
    let validationErrors = []

    if (step === 1) {
      validationErrors = validateStep1()
    } else if (step === 2) {
      validationErrors = validateStep2()
    } else if (step === 3) {
      validationErrors = validateStep3()
    }

    if (validationErrors.length > 0) {
      validationErrors.forEach((error) => {
        toast.error(error)
      })
      return
    }

    if (step === 1 && phoneAvailability === "taken") {
      toast.error("Phone number already registered")
      return
    }

    if (step === 1 && emailAvailability === "taken") {
      toast.error("Email already registered")
      return
    }

    if (step < 3) {
      setStep(step + 1)
    } else {
      handleSubmit()
    }
  }

  const handleSubmit = async () => {
    // Say which file is wrong before anything is sent (instead of a server error halfway through).
    const wrongPictures = [...(step2.menuImages || []), step2.profileImage].filter((f) => f instanceof File && !isImageFile(f))
    const wrongDocs = [step3.panImage, step3.gstImage, step3.fssaiImage].filter((f) => f instanceof File && !isImageOrPdfFile(f))
    if (wrongPictures.length || wrongDocs.length) {
      toast.error(`Remove ${[...wrongPictures, ...wrongDocs].map((f) => f.name).join(", ")}: only pictures${wrongDocs.length ? " or PDF (documents)" : ""} are allowed.`)
      setStep2((prev) => ({
        ...prev,
        menuImages: (prev.menuImages || []).filter((f) => !(f instanceof File) || isImageFile(f)),
        profileImage: prev.profileImage instanceof File && !isImageFile(prev.profileImage) ? null : prev.profileImage,
      }))
      return
    }

    setIsSubmitting(true)
    setFormErrors({})

    try {
      // Upload all images first
      let profileImageData = null
      if (step2.profileImage instanceof File) {
        profileImageData = await handleUpload(step2.profileImage, "appzeto/restaurant/profile")
      } else if (step2.profileImage?.url) {
        profileImageData = step2.profileImage
      }

      let menuImagesData = []
      for (const file of step2.menuImages.filter(f => f instanceof File)) {
        const uploaded = await handleUpload(file, "appzeto/restaurant/menu")
        menuImagesData.push(uploaded)
      }
      const existingMenuUrls = step2.menuImages.filter(img => !(img instanceof File) && (img?.url || (typeof img === 'string' && img.startsWith('http'))))
      menuImagesData = [...existingMenuUrls, ...menuImagesData]

      let panImageData = null
      if (step3.panImage instanceof File) {
        panImageData = await handleUpload(step3.panImage, "appzeto/restaurant/pan")
      } else if (step3.panImage?.url) {
        panImageData = step3.panImage
      }

      let gstImageData = null
      if (step3.gstRegistered && step3.gstImage) {
        if (step3.gstImage instanceof File) {
          gstImageData = await handleUpload(step3.gstImage, "appzeto/restaurant/gst")
        } else if (step3.gstImage?.url) {
          gstImageData = step3.gstImage
        }
      }

      let fssaiImageData = null
      if (step3.fssaiImage instanceof File) {
        fssaiImageData = await handleUpload(step3.fssaiImage, "appzeto/restaurant/fssai")
      } else if (step3.fssaiImage?.url) {
        fssaiImageData = step3.fssaiImage
      }

      // Prepare payload
      const payload = {
        // Step 1
        ...(outletOf[0] ? { parentRestaurantId: outletOf[0]._id } : {}),
        restaurantName: step1.restaurantName,
        dietaryType: step1.dietaryType,
        pureVegRestaurant: step1.dietaryType === "veg",
        ownerName: step1.ownerName,
        ownerEmail: step1.ownerEmail,
        ownerPhone: step1.ownerPhone,
        primaryContactNumber: step1.primaryContactNumber,
        zoneId: step1.zoneId,
        location: step1.location,
        // Step 2
        menuImages: menuImagesData,
        profileImage: profileImageData,
        cuisines: step2.cuisines,
        estimatedDeliveryTime: step2.estimatedDeliveryTime,
        outletTimings: step2.outletTimings,
        // Step 3
        panNumber: step3.panNumber,
        nameOnPan: step3.nameOnPan,
        panImage: panImageData,
        gstRegistered: step3.gstRegistered,
        gstNumber: step3.gstNumber,
        gstLegalName: step3.gstLegalName,
        gstAddress: step3.gstAddress,
        gstImage: gstImageData,
        fssaiNumber: step3.fssaiNumber,
        fssaiExpiry: step3.fssaiExpiry,
        fssaiImage: fssaiImageData,
        accountNumber: step3.accountNumber,
        ifscCode: step3.ifscCode,
        accountHolderName: step3.accountHolderName,
        accountType: step3.accountType,
      }

      // Call backend API
      const response = await adminAPI.createRestaurant(payload)

      const data = response?.data?.data ?? response?.data
      if (response?.data?.success !== false && data) {
        await clearPersistedFormData()
        // Invalidate the restaurant list cache so RestaurantsList re-fetches
        // fresh data (including the newly created restaurant) on navigation
        invalidateApprovedRestaurantsCache()
        toast.success("Restaurant created successfully!")
        setShowSuccessDialog(true)
        setTimeout(() => {
          navigate("/admin/food/restaurants")
        }, 2000)
      } else {
        throw new Error(response?.data?.message || "Failed to create restaurant")
      }
    } catch (error) {
      debugError("Error creating restaurant:", error)
      const errorMsg = error?.response?.data?.message || error?.message || "Failed to create restaurant. Please try again."
      toast.error(errorMsg)
      setFormErrors({ submit: errorMsg })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCheckPhone = async () => {
    const phone = step1.ownerPhone?.trim()
    if (!phone || !PHONE_REGEX.test(phone)) {
      setFormErrors((prev) => ({ ...prev, ownerPhone: "Please enter a valid 10-digit phone number" }))
      return
    }

    setPhoneAvailability("checking")
    try {
      const response = await adminAPI.checkRestaurantPhone(phone)
      const available = response?.data?.data?.available ?? response?.data?.available
      setPhoneAvailability(available ? "available" : "taken")
      setFormErrors((prev) => {
        const next = { ...prev }
        if (!available) {
          next.ownerPhone = "Phone number already registered"
        } else {
          delete next.ownerPhone
        }
        return next
      })
      if (available) {
        toast.success("Phone number is available!")
      } else {
        toast.error("Phone number already registered")
      }
    } catch {
      setPhoneAvailability("idle")
      toast.error("Failed to check phone availability")
    }
  }

  const handleCheckEmail = async () => {
    const email = step1.ownerEmail?.trim()
    if (!email || !EMAIL_REGEX.test(email)) {
      setFormErrors((prev) => ({ ...prev, ownerEmail: "Please enter a valid email address" }))
      return
    }

    setEmailAvailability("checking")
    try {
      const response = await adminAPI.checkRestaurantEmail(email)
      const available = response?.data?.data?.available ?? response?.data?.available
      setEmailAvailability(available ? "available" : "taken")
      setFormErrors((prev) => {
        const next = { ...prev }
        if (!available) {
          next.ownerEmail = "Email already registered"
        } else {
          delete next.ownerEmail
        }
        return next
      })
      if (available) {
        toast.success("Email is available!")
      } else {
        toast.error("Email already registered")
      }
    } catch {
      setEmailAvailability("idle")
      toast.error("Failed to check email availability")
    }
  }

  // Zones are loaded inside RestaurantLocationMapPicker (same as APK onboarding).

  // Render functions for each step
  const renderStep1 = () => (
    <div className="space-y-6">
      <section className="bg-white p-4 sm:p-6 rounded-md">
        <h2 className="text-lg font-semibold text-black mb-1">Outlet of an existing restaurant? (optional)</h2>
        <p className="text-xs text-gray-500 mb-3">Choose it if this is another outlet of an owner who already has a restaurant here. The owner then logs in once (with the main restaurant's phone) and sees all outlets in one panel. Skip this for a brand-new owner.</p>
        <Picker label="Main restaurant" picked={outletOf} onPick={chooseMain} />
        {outletOf[0] && (
          <button type="button" onClick={() => chooseMain([])} className="text-xs font-bold text-red-600">Not an outlet — clear</button>
        )}
      </section>
      <section className="bg-white p-4 sm:p-6 rounded-md">
        <h2 className="text-lg font-semibold text-black mb-4">Restaurant information</h2>
        <div className="space-y-4">
          <div>
            <Label className="text-xs text-gray-700">Restaurant name*</Label>
            <div className="mt-1 flex items-center gap-2">
              {step1.dietaryType ? (
                <DietTypeIcon type={step1.dietaryType} size="lg" />
              ) : null}
              <Input
                value={step1.restaurantName || ""}
                onChange={(e) => setStep1({ ...step1, restaurantName: e.target.value })}
                className="bg-white text-sm text-black placeholder-black flex-1"
                placeholder="Customers will see this name"
              />
            </div>
          </div>
          <div>
            <Label className="text-xs text-gray-700">Restaurant type*</Label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {DIETARY_OPTIONS.map((option) => {
                const selected = step1.dietaryType === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setStep1({ ...step1, dietaryType: option.value })}
                    className={`flex h-11 items-center justify-center gap-2 rounded-xl border-2 px-2 text-xs font-semibold transition-colors ${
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
            <p className="text-[11px] text-gray-500 mt-1">
              This helps users filter restaurants by dietary preference.
            </p>
          </div>
        </div>
      </section>

      <section className="bg-white p-4 sm:p-6 rounded-md">
        <h2 className="text-lg font-semibold text-black mb-4">Owner details</h2>
        <div className="space-y-4">
          <div>
            <Label className="text-xs text-gray-700">Full name*</Label>
            <Input
              value={step1.ownerName || ""}
              onChange={(e) => setStep1({ ...step1, ownerName: normalizeName(e.target.value) })}
              className="mt-1 bg-white text-sm text-black placeholder-black"
              placeholder="Owner full name"
            />
          </div>
          <div>
            <Label className="text-xs text-gray-700">Email address*</Label>
            <div className="flex gap-2">
              <Input
                type="email"
                value={step1.ownerEmail || ""}
                onChange={(e) => {
                  setStep1({ ...step1, ownerEmail: e.target.value })
                  setEmailAvailability("idle")
                  if (formErrors.ownerEmail) {
                    setFormErrors((prev) => { const next = {...prev}; delete next.ownerEmail; return next; })
                  }
                }}
                className="mt-1 bg-white text-sm text-black placeholder-black flex-1"
                placeholder="owner@example.com"
              />
              <Button type="button" onClick={handleCheckEmail} disabled={emailAvailability === "checking" || emailAvailability === "available"} className="mt-1 bg-black text-white px-4">
                {emailAvailability === "checking" ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save"}
              </Button>
            </div>
            {formErrors.ownerEmail ? (
              <p className="mt-1 text-[11px] text-red-600">{formErrors.ownerEmail}</p>
            ) : emailAvailability === "available" ? (
              <p className="mt-1 text-[11px] text-green-600">Email is available</p>
            ) : null}
          </div>
          <div>
            <Label className="text-xs text-gray-700">Phone number*</Label>
            <div className="flex gap-2">
              <Input
                value={step1.ownerPhone || ""}
                onChange={(e) => {
                  setStep1({ ...step1, ownerPhone: sanitizeDigits(e.target.value).slice(0, 10) })
                  setPhoneAvailability("idle")
                  if (formErrors.ownerPhone) {
                    setFormErrors((prev) => { const next = {...prev}; delete next.ownerPhone; return next; })
                  }
                }}
                className="mt-1 bg-white text-sm text-black placeholder-black flex-1"
                placeholder="10-digit mobile number"
                inputMode="numeric"
                maxLength={10}
              />
              <Button type="button" onClick={handleCheckPhone} disabled={phoneAvailability === "checking" || phoneAvailability === "available"} className="mt-1 bg-black text-white px-4">
                {phoneAvailability === "checking" ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save"}
              </Button>
            </div>
            {formErrors.ownerPhone ? (
              <p className="mt-1 text-[11px] text-red-600">{formErrors.ownerPhone}</p>
            ) : phoneAvailability === "available" ? (
              <p className="mt-1 text-[11px] text-green-600">Phone number is available</p>
            ) : null}
          </div>
        </div>
      </section>

      <section className="bg-white p-4 sm:p-6 rounded-md space-y-4">
        <h2 className="text-lg font-semibold text-black">Restaurant contact & location</h2>
        <div>
          <Label className="text-xs text-gray-700">Primary contact number*</Label>
          <Input
            value={step1.primaryContactNumber || ""}
            onChange={(e) => setStep1({ ...step1, primaryContactNumber: sanitizeDigits(e.target.value).slice(0, 10) })}
            className="mt-1 bg-white text-sm text-black placeholder-black"
            placeholder="Restaurant's primary contact number"
            inputMode="numeric"
            maxLength={10}
          />
        </div>
        <div>
          <Label className="text-xs text-gray-700">Restaurant location*</Label>
          <p className="text-[11px] text-gray-500 mt-1 mb-2">
            Select a service zone, then pin the restaurant location inside the zone on the map (same as APK registration).
          </p>
          <RestaurantLocationMapPicker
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
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <Label className="text-xs text-gray-700">Area / Sector / Locality*</Label>
            <Input
              value={step1.location?.area || ""}
              onChange={(e) => setStep1({ ...step1, location: { ...step1.location, area: e.target.value } })}
              className="mt-1 bg-white text-sm"
              placeholder="Locality"
            />
          </div>
          <div>
            <Label className="text-xs text-gray-700">City*</Label>
            <Input
              value={step1.location?.city || ""}
              readOnly={Boolean(step1.zoneId)}
              onChange={(e) => setStep1({ ...step1, location: { ...step1.location, city: e.target.value } })}
              className={`mt-1 bg-white text-sm${step1.zoneId ? " bg-gray-50" : ""}`}
              placeholder={step1.zoneId ? "Set from selected zone" : "City"}
            />
          </div>
          <div>
            <Label className="text-xs text-gray-700">Pincode*</Label>
            <Input
              value={step1.location?.pincode || ""}
              onChange={(e) =>
                setStep1({
                  ...step1,
                  location: { ...step1.location, pincode: normalizePincode(e.target.value) },
                })
              }
              className="mt-1 bg-white text-sm"
              placeholder="6-digit pincode"
              inputMode="numeric"
              maxLength={6}
            />
          </div>
          <div className="sm:col-span-2">
            <Label className="text-xs text-gray-700">State</Label>
            <Input
              value={step1.location?.state || ""}
              onChange={(e) => setStep1({ ...step1, location: { ...step1.location, state: e.target.value } })}
              className="mt-1 bg-white text-sm"
              placeholder="State"
            />
          </div>
        </div>
      </section>
    </div>
  )

  const renderStep2 = () => (
    <div className="space-y-6">
      <section className="bg-white p-4 sm:p-6 rounded-md space-y-5">
        <h2 className="text-lg font-semibold text-black">Menu & photos</h2>
        <div className="space-y-2">
          <Label className="text-xs font-medium text-gray-700">Menu images*</Label>
          <div className="mt-1 border border-dashed border-gray-300 rounded-md bg-gray-50/70 px-4 py-3">
            <label htmlFor="menuImagesInput" className="inline-flex justify-center items-center gap-1.5 px-3 py-1.5 rounded-sm bg-white text-black border-black text-xs font-medium cursor-pointer w-full items-center">
              <Upload className="w-4.5 h-4.5" />
              <span>Choose files</span>
            </label>
            <input
              id="menuImagesInput"
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const files = splitImages(Array.from(e.target.files || []))
                if (files.length) {
                  setStep2((prev) => ({ ...prev, menuImages: [...(prev.menuImages || []), ...files] }))
                }
                e.target.value = ''
              }}
            />
          </div>
          {step2.menuImages.length > 0 && (
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
              {step2.menuImages.map((file, idx) => {
                const imageUrl = file instanceof File ? URL.createObjectURL(file) : (file?.url || file)
                return (
                  <div key={idx} className="relative aspect-[4/5] rounded-md overflow-hidden bg-gray-100">
                    {imageUrl && <img src={imageUrl} alt={`Menu ${idx + 1}`} className="w-full h-full object-cover" />}
                    <button
                      type="button"
                      onClick={() => setStep2((prev) => ({ ...prev, menuImages: prev.menuImages.filter((_, i) => i !== idx) }))}
                      className="absolute top-1 right-1 p-1 bg-red-500 text-white rounded-full hover:bg-red-600"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-medium text-gray-700">Restaurant profile image*</Label>
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 rounded-full bg-gray-100 flex items-center justify-center overflow-hidden">
              {step2.profileImage ? (
                (() => {
                  const imageSrc = step2.profileImage instanceof File ? URL.createObjectURL(step2.profileImage) : (step2.profileImage?.url || step2.profileImage)
                  return imageSrc ? <img src={imageSrc} alt="Profile" className="w-full h-full object-cover" /> : <ImageIcon className="w-6 h-6 text-gray-500" />
                })()
              ) : (
                <ImageIcon className="w-6 h-6 text-gray-500" />
              )}
            </div>
            <label htmlFor="profileImageInput" className="inline-flex justify-center items-center gap-1.5 px-3 py-1.5 rounded-sm bg-white text-black border-black text-xs font-medium cursor-pointer">
              <Upload className="w-4.5 h-4.5" />
              <span>Upload</span>
            </label>
            <input
              id="profileImageInput"
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = splitImages(e.target.files?.[0] ? [e.target.files[0]] : [])[0] || null
                if (file) setStep2((prev) => ({ ...prev, profileImage: file }))
                e.target.value = ''
              }}
            />
          </div>
        </div>
      </section>

      <section className="bg-white p-4 sm:p-6 rounded-md space-y-5">
        <div>
          <Label className="text-xs text-gray-700">Select cuisines*</Label>
          <p className="text-[11px] text-gray-500 mt-1">Choose all that apply (same as APK registration)</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {CUISINE_OPTIONS.map((cuisine) => {
              const active = step2.cuisines.includes(cuisine)
              return (
                <button
                  key={cuisine}
                  type="button"
                  onClick={() => {
                    setStep2((prev) => {
                      const exists = prev.cuisines.includes(cuisine)
                      if (exists) return { ...prev, cuisines: prev.cuisines.filter((c) => c !== cuisine) }
                      return { ...prev, cuisines: [...prev.cuisines, cuisine] }
                    })
                  }}
                  className={`px-3 py-1.5 text-xs rounded-full ${active ? "bg-black text-white" : "bg-gray-100 text-gray-800"}`}
                >
                  {cuisine}
                </button>
              )
            })}
          </div>
        </div>

        <OutletTimingsEditor
          value={step2.outletTimings}
          onChange={(outletTimings) => setStep2((prev) => ({ ...prev, outletTimings }))}
        />

        <div>
          <Label className="text-xs text-gray-700">Preparation time* (applies to all items; late orders are flagged)</Label>
          <Select
            value={step2.estimatedDeliveryTime || ""}
            onValueChange={(value) => setStep2({ ...step2, estimatedDeliveryTime: value })}
          >
            <SelectTrigger className="mt-1 bg-white text-sm">
              <SelectValue placeholder="Select preparation time" />
            </SelectTrigger>
            <SelectContent>
              {ESTIMATED_DELIVERY_TIME_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>
    </div>
  )

  const renderStep3 = () => (
    <div className="space-y-6">
      <section className="bg-white p-4 sm:p-6 rounded-md space-y-4">
        <h2 className="text-lg font-semibold text-black">PAN details (Optional)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label className="text-xs text-gray-700">PAN number (Optional)</Label>
            <Input
              value={step3.panNumber || ""}
              onChange={(e) => setStep3({ ...step3, panNumber: sanitizePan(e.target.value) })}
              className="mt-1 bg-white text-sm text-black placeholder-black"
              placeholder="ABCDE1234F"
              maxLength={10}
            />
          </div>
          <div>
            <Label className="text-xs text-gray-700">Name on PAN (Optional)</Label>
            <Input
              value={step3.nameOnPan || ""}
              onChange={(e) => setStep3({ ...step3, nameOnPan: normalizeName(e.target.value) })}
              className="mt-1 bg-white text-sm text-black placeholder-black"
            />
          </div>
        </div>
        <div>
          <Label className="text-xs text-gray-700">PAN image (Optional)</Label>
          <Input
            type="file"
            accept="image/*,application/pdf"
            onChange={(e) => {
              const f = e.target.files?.[0] || null
              if (f && !isImageOrPdfFile(f)) { toast.error(`${f.name}: choose a picture or a PDF.`); e.target.value = ""; return }
              setStep3({ ...step3, panImage: f })
            }}
            className="mt-1 bg-white text-sm text-black placeholder-black"
          />
          {step3.panImage && (
            <div className="mt-2 flex items-center gap-3">
              <div className="h-14 w-14 overflow-hidden rounded-md border border-gray-200 bg-gray-50">
                <img src={getStoredImageSrc(step3.panImage)} alt="PAN document" className="h-full w-full object-cover" />
              </div>
              <p className="text-xs text-gray-600">Selected: {getStoredFileLabel(step3.panImage)}</p>
            </div>
          )}
        </div>
      </section>

      <section className="bg-white p-4 sm:p-6 rounded-md space-y-4">
        <h2 className="text-lg font-semibold text-black">GST details</h2>
        <div className="flex gap-4 items-center text-sm">
          <span className="text-gray-700">GST registered?</span>
          <button
            type="button"
            onClick={() => setStep3({ ...step3, gstRegistered: true })}
            className={`px-3 py-1.5 text-xs rounded-full ${step3.gstRegistered ? "bg-black text-white" : "bg-gray-100 text-gray-800"}`}
          >
            Yes
          </button>
          <button
            type="button"
            onClick={() => setStep3({ ...step3, gstRegistered: false })}
            className={`px-3 py-1.5 text-xs rounded-full ${!step3.gstRegistered ? "bg-black text-white" : "bg-gray-100 text-gray-800"}`}
          >
            No
          </button>
        </div>
        {step3.gstRegistered && (
          <div className="space-y-3">
            <Input value={step3.gstNumber || ""} onChange={(e) => setStep3({ ...step3, gstNumber: sanitizeGst(e.target.value) })} className="bg-white text-sm" placeholder="GST number*" maxLength={15} />
            <Input value={step3.gstLegalName || ""} onChange={(e) => setStep3({ ...step3, gstLegalName: normalizeName(e.target.value) })} className="bg-white text-sm" placeholder="Legal name*" />
            <Input value={step3.gstAddress || ""} onChange={(e) => setStep3({ ...step3, gstAddress: e.target.value })} className="bg-white text-sm" placeholder="Registered address*" />
            <Input type="file" accept="image/*,application/pdf" onChange={(e) => {
              const f = e.target.files?.[0] || null
              if (f && !isImageOrPdfFile(f)) { toast.error(`${f.name}: choose a picture or a PDF.`); e.target.value = ""; return }
              setStep3({ ...step3, gstImage: f })
            }} className="bg-white text-sm" />
            {step3.gstImage && (
              <div className="flex items-center gap-3">
                <div className="h-14 w-14 overflow-hidden rounded-md border border-gray-200 bg-gray-50">
                  <img src={getStoredImageSrc(step3.gstImage)} alt="GST document" className="h-full w-full object-cover" />
                </div>
                <p className="text-xs text-gray-600">Selected: {getStoredFileLabel(step3.gstImage)}</p>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="bg-white p-4 sm:p-6 rounded-md space-y-4">
        <h2 className="text-lg font-semibold text-black">FSSAI details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input value={step3.fssaiNumber || ""} onChange={(e) => setStep3({ ...step3, fssaiNumber: sanitizeFssai(e.target.value) })} className="bg-white text-sm" placeholder="FSSAI number*" inputMode="numeric" maxLength={14} />
          <div>
            <Label className="text-xs text-gray-700 mb-1 block">FSSAI expiry date (Optional)</Label>
            <Input
              type="date"
              value={step3.fssaiExpiry || ""}
              onChange={(e) => setStep3({ ...step3, fssaiExpiry: e.target.value })}
              min={getTodayLocalYMD()}
              autoComplete="off"
              className="bg-white text-sm"
            />
          </div>
        </div>
        <Input type="file" accept="image/*,application/pdf" onChange={(e) => {
          const f = e.target.files?.[0] || null
          if (f && !isImageOrPdfFile(f)) { toast.error(`${f.name}: choose a picture or a PDF.`); e.target.value = ""; return }
          setStep3({ ...step3, fssaiImage: f })
        }} className="bg-white text-sm" />
        {step3.fssaiImage && (
          <div className="flex items-center gap-3">
            <div className="h-14 w-14 overflow-hidden rounded-md border border-gray-200 bg-gray-50">
              <img src={getStoredImageSrc(step3.fssaiImage)} alt="FSSAI document" className="h-full w-full object-cover" />
            </div>
            <p className="text-xs text-gray-600">Selected: {getStoredFileLabel(step3.fssaiImage)}</p>
          </div>
        )}
      </section>

      <section className="bg-white p-4 sm:p-6 rounded-md space-y-4">
        <h2 className="text-lg font-semibold text-black">Bank account details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input value={step3.accountNumber || ""} onChange={(e) => setStep3({ ...step3, accountNumber: sanitizeDigits(e.target.value).slice(0, 18) })} className="bg-white text-sm" placeholder="Account number*" inputMode="numeric" maxLength={18} />
          <Input value={step3.confirmAccountNumber || ""} onChange={(e) => setStep3({ ...step3, confirmAccountNumber: sanitizeDigits(e.target.value).slice(0, 18) })} className="bg-white text-sm" placeholder="Re-enter account number*" inputMode="numeric" maxLength={18} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input value={step3.ifscCode || ""} onChange={(e) => setStep3({ ...step3, ifscCode: sanitizeIfsc(e.target.value) })} className="bg-white text-sm" placeholder="IFSC code*" maxLength={11} />
          <select value={step3.accountType || ""} onChange={(e) => setStep3({ ...step3, accountType: e.target.value })} className="bg-white text-sm border border-input rounded-md h-10 px-3">
            <option value="">Select account type</option>
            <option value="Saving">Saving</option>
            <option value="Current">Current</option>
          </select>
        </div>
        <Input value={step3.accountHolderName || ""} onChange={(e) => setStep3({ ...step3, accountHolderName: normalizeName(e.target.value) })} className="bg-white text-sm" placeholder="Account holder name*" />
      </section>
    </div>
  )

  const renderStep = () => {
    if (step === 1) return renderStep1()
    if (step === 2) return renderStep2()
    return renderStep3()
  }

  return (
    <div className="min-h-screen bg-gray-100 flex flex-col">
      <header className="px-4 py-4 sm:px-6 sm:py-5 bg-white space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Building2 className="w-5 h-5 text-blue-600" />
            <div>
              <div className="text-sm font-semibold text-black">Add New Restaurant</div>
              <div className="text-[11px] text-gray-500">
                {ONBOARDING_STEPS.find((s) => s.id === step)?.title || `Step ${step}`}
                {" — "}
                {ONBOARDING_STEPS.find((s) => s.id === step)?.subtitle || ""}
              </div>
            </div>
          </div>
          <div className="text-xs text-gray-600">Step {step} of 3</div>
        </div>
        <OnboardingProgress
          currentStep={step}
          completedSteps={new Set(Array.from({ length: Math.max(0, step - 1) }, (_, i) => i + 1))}
          onStepSelect={(next) => {
            if (next < step) setStep(next)
          }}
        />
      </header>

      <main ref={mainContentRef} className="flex-1 px-4 sm:px-6 py-4 space-y-4">
        {renderStep()}
      </main>

      {formErrors.submit && (
        <div className="px-4 sm:px-6 pb-2 text-xs text-red-600">{formErrors.submit}</div>
      )}

      <footer className="px-4 sm:px-6 py-3 bg-white">
        <div className="flex justify-between items-center">
          <Button
            variant="ghost"
            disabled={step === 1 || isSubmitting}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="text-sm text-gray-700 bg-transparent"
          >
            Back
          </Button>
          <Button
            onClick={handleNext}
            disabled={
              isSubmitting ||
              (step === 1 && (phoneAvailability !== "available" || emailAvailability !== "available"))
            }
            className="text-sm bg-black text-white px-6"
          >
            {step === 3 ? (isSubmitting ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Creating... </> : "Create Restaurant") : isSubmitting ? "Saving..." : "Continue"}
          </Button>
        </div>
      </footer>

      {/* Success Dialog */}
      <Dialog open={showSuccessDialog} onOpenChange={setShowSuccessDialog}>
        <DialogContent className="max-w-md bg-white p-0">
          <div className="p-8 text-center">
            <div className="flex justify-center mb-4">
              <div className="relative">
                <div className="absolute inset-0 bg-emerald-100 rounded-full animate-ping opacity-75"></div>
                <div className="relative bg-emerald-500 rounded-full p-4">
                  <CheckCircle2 className="w-12 h-12 text-white" />
                </div>
              </div>
            </div>
            <DialogHeader>
              <DialogTitle className="text-2xl font-bold text-slate-900 mb-2">Restaurant Created Successfully!</DialogTitle>
              <DialogDescription className="text-sm text-slate-600">
                The restaurant has been created successfully.
              </DialogDescription>
            </DialogHeader>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}




