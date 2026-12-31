import { useEffect, useState } from "react";
import { toast } from "sonner";
import apiClient, { uploadAPI } from "@/services/api";
import { shrinkImage } from "@/shared/utils/shrinkImage";
import { BLANK_ITEMS, mergeLanding } from "../../../../landing/landingContent";

const INPUT = "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal text-gray-900";
const label = (key) => key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
const TITLES = { brand: "Logo & Colour", hero: "Top Banner", services: "Services", steps: "How It Works", download: "Download Apps", partner: "Become a Partner", reviews: "Customer Reviews", contact: "Contact & Social", footer: "Footer" };
// Sizes follow how LandingPage.jsx shows each image.
const IMAGE_SIZES = {
  "brand.logoImage": "512 × 512 px (square)",
  "hero.image": "1080 × 1080 px (square)",
  "services.cards.image": "800 × 800 px (square, shown in a circle)",
  "steps.image": "1200 × 600 px (landscape, 2:1)",
  "download.image": "800 × 800 px (transparent PNG)",
  "partner.cards.image": "600 × 600 px (square, shown in a circle)",
  "reviews.image": "300 × 300 px (square, shown in a circle)",
};

// The form is built from the content shape, so a new field in landingContent.js needs nothing here.
function Field({ name, path, value, onChange }) {
  const [uploading, setUploading] = useState(false);

  if (Array.isArray(value)) {
    const move = (i, by) => {
      const next = [...value];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      onChange(next);
    };
    return (
      <div className="space-y-3 md:col-span-2">
        <p className="text-sm font-semibold text-gray-700">{label(name)}</p>
        {value.map((item, i) => (
          <div key={i} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
            <div className="mb-2 flex justify-end gap-3 text-xs font-semibold text-gray-700">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="disabled:opacity-30">↑ Up</button>
              <button type="button" disabled={i === value.length - 1} onClick={() => move(i, 1)} className="disabled:opacity-30">↓ Down</button>
              <button type="button" onClick={() => onChange(value.filter((_, n) => n !== i))} className="text-red-600">Remove</button>
            </div>
            <Group path={path} value={item} onChange={(v) => onChange(value.map((old, n) => (n === i ? v : old)))} />
          </div>
        ))}
        <button type="button" onClick={() => onChange([...value, { ...BLANK_ITEMS[path] }])} className="rounded-lg border border-dashed border-gray-400 px-3 py-1.5 text-sm font-semibold text-gray-700">+ Add</button>
      </div>
    );
  }

  if (typeof value === "boolean") {
    return (
      <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 md:col-span-2">
        <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /> Show this section
      </label>
    );
  }

  const upload = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await uploadAPI.uploadMedia(await shrinkImage(file), { folder: "website/landing" });
      onChange(res.data.data.url);
    } catch (error) {
      toast.error(error.response?.data?.message || "Image upload failed");
    } finally {
      setUploading(false);
    }
  };

  if (/image$/i.test(name)) {
    return (
      <div className="text-xs font-semibold text-gray-600">
        {label(name)}
        {IMAGE_SIZES[path] && <span className="block font-normal text-gray-500">Best size: {IMAGE_SIZES[path]}</span>}
        <span className="mt-1 flex items-center gap-3">
          {value ? <img src={value} alt="" className="h-16 w-20 shrink-0 rounded-lg bg-gray-900 object-contain" /> : <span className="text-gray-400">No image</span>}
          <input type="file" accept="image/png,image/jpeg,image/webp" aria-label={label(name)} disabled={uploading} onChange={(e) => upload(e.target.files?.[0])} className="min-w-0 text-xs" />
          {uploading && <span>Uploading…</span>}
          {value && <button type="button" onClick={() => onChange("")} className="text-red-600">Remove</button>}
        </span>
      </div>
    );
  }

  return (
    <label className="block text-xs font-semibold text-gray-600">
      {label(name)}
      {name === "accentColor" ? (
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 block h-10 w-20" />
      ) : /^(text|subtitle|about|address)$/.test(name) ? (
        <textarea rows={2} value={value || ""} onChange={(e) => onChange(e.target.value)} className={`${INPUT} mt-1`} />
      ) : (
        <input value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder={/link$/i.test(name) ? "https://… or /food/user" : ""} className={`${INPUT} mt-1`} />
      )}
    </label>
  );
}

function Group({ path, value, onChange }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {Object.entries(value).map(([key, v]) => (
        <Field key={key} name={key} path={`${path}.${key}`} value={v} onChange={(next) => onChange({ ...value, [key]: next })} />
      ))}
    </div>
  );
}

export default function WebsiteLandingPage() {
  const [content, setContent] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiClient.get("/common/admin/landing-page", { contextModule: "admin" })
      .then((res) => setContent(mergeLanding(res?.data?.data?.content)))
      .catch((error) => toast.error(error.response?.data?.message || "Could not load the landing page"));
  }, []);

  const save = async (next) => {
    setSaving(true);
    try {
      await apiClient.put("/common/admin/landing-page", { content: next }, { contextModule: "admin" });
      setContent(mergeLanding(next));
      toast.success("Landing page saved");
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  if (!content) return <p className="p-6 text-sm text-gray-500">Loading…</p>;

  return (
    <div className="space-y-4 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Website Landing Page</h1>
          <p className="text-xs text-gray-500">The page visitors see at the home address of the website.</p>
        </div>
        <div className="flex gap-2 text-sm font-semibold">
          <a href="/" target="_blank" rel="noreferrer" className="rounded-lg border border-gray-300 px-4 py-2 text-gray-700">View page</a>
          <button type="button" disabled={saving} onClick={() => window.confirm("Replace all your changes with the default page?") && save(null)} className="rounded-lg border border-red-300 px-4 py-2 text-red-600">Reset</button>
          <button type="button" disabled={saving} onClick={() => save(content)} className="rounded-lg bg-green-600 px-5 py-2 text-white disabled:opacity-50">{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
      {Object.entries(content).map(([key, value]) => (
        <details key={key} open={key === "hero"} className="rounded-xl border border-gray-200 bg-white p-4">
          <summary className="cursor-pointer font-bold text-gray-900">{TITLES[key] || label(key)}</summary>
          <div className="mt-3">
            <Group path={key} value={value} onChange={(next) => setContent({ ...content, [key]: next })} />
          </div>
        </details>
      ))}
      <button type="button" disabled={saving} onClick={() => save(content)} className="rounded-lg bg-green-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save"}</button>
    </div>
  );
}
