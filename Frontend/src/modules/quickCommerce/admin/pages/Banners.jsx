import React, { useEffect, useRef, useState } from "react";
import { HiOutlineArrowDown, HiOutlineArrowUp, HiOutlinePhoto, HiOutlinePlus, HiOutlineTrash } from "react-icons/hi2";
import { adminApi } from "../services/adminApi";
import Card from "@shared/components/ui/Card";
import { useToast } from "@shared/components/ui/Toast";
import { resolveQuickImageUrl } from "../../user/utils/image";

/**
 * Simple banners for the Marketplace home page: add as many images as you like, order them, save.
 * Stored in the existing home hero config (banners.items), which the customer app already shows
 * as the top carousel, so no customer-side change is needed.
 */
export default function Banners() {
  const { showToast } = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(0);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    adminApi
      .getHeroConfig({ pageType: "home" })
      .then((res) => {
        const list = res.data?.result?.banners?.items || [];
        setItems(list.filter((b) => b?.imageUrl).map((b) => ({ imageUrl: b.imageUrl, status: b.status || "active" })));
      })
      .catch(() => showToast("Failed to load banners", "error"))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploading((n) => n + files.length);
    for (const file of files) {
      try {
        const fd = new FormData();
        fd.append("image", file);
        const res = await adminApi.uploadExperienceBanner(fd);
        const url = res.data?.result?.url || res.data?.url;
        if (!url) throw new Error("no url");
        setItems((prev) => [...prev, { imageUrl: url, status: "active" }]);
        setDirty(true);
      } catch {
        showToast(`Could not upload ${file.name}`, "error");
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const move = (i, d) => {
    setItems((prev) => {
      const next = [...prev];
      const j = i + d;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setDirty(true);
  };

  const remove = (i) => {
    setItems((prev) => prev.filter((_, idx) => idx !== i));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      await adminApi.setHeroConfig({
        pageType: "home",
        banners: {
          items: items.map((b) => ({ imageUrl: b.imageUrl, title: "", subtitle: "", linkType: "none", linkValue: "", status: "active" })),
        },
      });
      setDirty(false);
      showToast("Banners saved. They are live on the customer app.", "success");
    } catch {
      showToast("Failed to save banners", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="ds-h1">Banners</h1>
          <p className="ds-description mt-1">Banners shown at the top of the customer Marketplace home page, in this order.</p>
          <p className="text-xs font-bold text-slate-500 mt-1">Best size: 1200 × 450 px (landscape, 8:3), JPG/PNG/WebP. Keep text in the middle; the edges can be cropped on small phones.</p>
        </div>
        <div className="flex items-center gap-2">
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => addFiles(e.target.files)} />
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold hover:bg-slate-50">
            <HiOutlinePlus className="h-4 w-4" /> Add banners
          </button>
          <button type="button" onClick={save} disabled={saving || !dirty || uploading > 0} className="px-5 py-2.5 rounded-xl bg-green-600 text-white text-sm font-bold disabled:opacity-40">
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>

      <Card className="p-4">
        {loading ? (
          <p className="text-sm text-slate-500">Loading...</p>
        ) : items.length === 0 && uploading === 0 ? (
          <div className="py-14 text-center text-slate-400">
            <HiOutlinePhoto className="mx-auto h-10 w-10" />
            <p className="mt-2 text-sm font-semibold">No banners yet. Click "Add banners" and pick one or many images.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((b, i) => (
              <div key={`${b.imageUrl}-${i}`} className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <img src={resolveQuickImageUrl(b.imageUrl)} alt={`Banner ${i + 1}`} className="w-full aspect-[8/3] object-cover bg-slate-100" />
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-xs font-bold text-slate-500">#{i + 1}</span>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30" aria-label="Move up"><HiOutlineArrowUp className="h-4 w-4" /></button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30" aria-label="Move down"><HiOutlineArrowDown className="h-4 w-4" /></button>
                    <button type="button" onClick={() => remove(i)} className="p-1.5 rounded-lg text-red-600 hover:bg-red-50" aria-label="Delete"><HiOutlineTrash className="h-4 w-4" /></button>
                  </div>
                </div>
              </div>
            ))}
            {uploading > 0 && (
              <div className="rounded-xl border border-dashed border-slate-300 h-44 flex items-center justify-center text-sm text-slate-400">Uploading {uploading}...</div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
