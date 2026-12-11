import React, { useRef, useState } from "react";
import { Camera, ShieldCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/services/api/axios";

export function SelfieCheckModal({ open, completedCount = 3, onVerified }) {
  const inputRef = useRef(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleUpload = async () => {
    if (!selectedFile) {
      toast.error("Please capture a live camera selfie first.");
      return;
    }
    try {
      setSubmitting(true);
      const fd = new FormData();
      fd.append("selfie", selectedFile);
      const res = await apiClient.post("/food/delivery/selfie-check", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      toast.success("Selfie verified! You can now receive new orders.");
      setSelectedFile(null);
      setPreviewUrl("");
      onVerified?.(res?.data?.data);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to upload selfie");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1200] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <Camera className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Live Camera Selfie Required</h2>
            <p className="text-xs text-slate-500">
              You completed {completedCount} orders. Capture a real camera selfie to continue receiving Food, QC &amp; Taxi orders.
            </p>
          </div>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="user"
          onChange={handleFileChange}
          className="hidden"
        />

        {previewUrl ? (
          <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
            <img src={previewUrl} alt="Selfie preview" className="w-full h-56 object-cover" />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="w-full h-44 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 flex flex-col items-center justify-center gap-2 text-emerald-700 hover:bg-emerald-50 transition"
          >
            <Camera className="w-8 h-8" />
            <span className="text-xs font-bold uppercase tracking-wider">Open Camera &amp; Click Selfie</span>
          </button>
        )}

        <div className="flex gap-2">
          {previewUrl && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => inputRef.current?.click()}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Retake
            </button>
          )}
          <button
            type="button"
            disabled={submitting || !selectedFile}
            onClick={handleUpload}
            className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            {submitting ? "Uploading..." : "Verify & Continue"}
          </button>
        </div>
      </div>
    </div>
  );
}
