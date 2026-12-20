import { Camera, Upload } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@food/components/ui/dialog"
import { isFlutterBridgeAvailable, openCamera, openGallery } from "@food/utils/imageUploadUtils"

/**
 * ImageSourcePicker component to choose between Camera and Gallery
 * This shows a dialog in-app and handles the selection
 */
export const ImageSourcePicker = ({ 
  isOpen, 
  onClose, 
  onFileSelect, 
  title = "Update photo",
  description = "Choose how you want to upload your photo.",
  fileNamePrefix = "upload",
  galleryInputRef = null
}) => {
  
  const handleOpenCamera = async () => {
    try {
      onClose()
      await openCamera({
        onSelectFile: onFileSelect,
        fileNamePrefix: fileNamePrefix
      })
    } catch (error) {
      console.error("Camera error caught in ImageSourcePicker:", error)
      // Silently fail - toast already shown in openCamera function
    }
  }

  const handlePickFromDevice = async () => {
    try {
      onClose()
      
      // 1. Try Bridge first
      if (isFlutterBridgeAvailable()) {
        await openGallery({
          onSelectFile: onFileSelect,
          fileNamePrefix: fileNamePrefix
        })
        return
      }

      // 2. Try provided ref (Standard browser behavior)
      if (galleryInputRef && galleryInputRef.current) {
        galleryInputRef.current.click()
      } else {
        // 3. Last resort - generic browser input
        const input = document.createElement("input")
        input.type = "file"
        input.accept = "image/*"
        input.onchange = (e) => {
          const file = e.target.files?.[0]
          if (file) onFileSelect(file)
        }
        input.click()
      }
    } catch (error) {
      console.error("Gallery error caught in ImageSourcePicker:", error)
      // Silently fail - toast already shown if needed
    }
  }

  // If no bridge is available, we might not even need the dialog if we want to default to gallery
  // But usually users might still want a camera option if their browser supports it.

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-sm w-[calc(100%-2rem)] rounded-2xl p-0 overflow-hidden top-1/2 left-1/2 bottom-auto translate-x-[-50%] translate-y-[-50%] data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95">
        <DialogHeader className="p-5 pb-3">
          <DialogTitle className="text-lg font-bold text-gray-900">{title}</DialogTitle>
          <DialogDescription className="text-sm text-gray-500">
            {description}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 px-5 pb-5">
          <button
            type="button"
            onClick={handleOpenCamera}
            className="w-full p-3 rounded-xl border-2 border-gray-200 bg-white hover:border-gray-300 transition-all flex items-center justify-between group active:scale-[0.98]"
          >
            <span className="font-medium text-sm text-gray-900">Use Camera</span>
            <div className="p-2 rounded-lg bg-orange-50 group-hover:bg-orange-100 transition-colors">
              <Camera className="h-5 w-5 text-orange-600" />
            </div>
          </button>
          <button
            type="button"
            onClick={handlePickFromDevice}
            className="w-full p-3 rounded-xl border-2 border-gray-200 bg-white hover:border-gray-300 transition-all flex items-center justify-between group active:scale-[0.98]"
          >
            <span className="font-medium text-sm text-gray-900">Upload from Device</span>
            <div className="p-2 rounded-lg bg-blue-50 group-hover:bg-blue-100 transition-colors">
              <Upload className="h-5 w-5 text-blue-600" />
            </div>
          </button>
          {/* The app's gallery returns photos only, so a PDF goes through the file input. */}
          {isFlutterBridgeAvailable() && galleryInputRef?.current?.accept?.includes("pdf") && (
            <button
              type="button"
              onClick={() => {
                onClose()
                galleryInputRef.current?.click()
              }}
              className="w-full p-3 rounded-xl border-2 border-gray-200 bg-white hover:border-gray-300 transition-all flex items-center justify-between group active:scale-[0.98]"
            >
              <span className="font-medium text-sm text-gray-900">Upload PDF</span>
              <div className="p-2 rounded-lg bg-red-50 group-hover:bg-red-100 transition-colors">
                <Upload className="h-5 w-5 text-red-600" />
              </div>
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

