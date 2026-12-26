import { buildOpeningHoursLabel } from "./openingHours";

// Outlets listed during onboarding. Pictures (File objects) live in memory only and survive the move to the
// "pending approval" page; the text fields are also kept in localStorage in case the page is reloaded.
// shortcut: a reload between onboarding and the pending page loses the pictures, the outlets are still saved without them.
const KEY = "seller_planned_outlets";
let memory = null;

export function readPlanned() {
  if (memory) return memory;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    memory = Array.isArray(raw) ? raw.map((x) => (typeof x === "string" ? { shopName: x } : x)) : [];
  } catch {
    memory = [];
  }
  return memory;
}

export function writePlanned(list) {
  memory = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list.map(({ file, preview, ...rest }) => rest)));
  } catch { /* storage blocked */ }
}

export function clearPlanned() {
  memory = null;
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** multipart body for PUT /seller/outlets/planned */
export function plannedFormData(list) {
  const clean = list.filter((o) => String(o.shopName || "").trim());
  const fd = new FormData();
  fd.append("outlets", JSON.stringify(clean.map((o) => ({
    shopName: o.shopName.trim(),
    openingHours: buildOpeningHoursLabel(o.openingTime, o.closingTime),
    businessCategoryIds: o.categoryIds || [],
  }))));
  clean.forEach((o, i) => { if (o.file) fd.append(`image_${i}`, o.file); });
  return { fd, count: clean.length };
}
