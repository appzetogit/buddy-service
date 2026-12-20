// Documents can be a PDF. An <img> cannot draw one, so show a "PDF" tile that opens the file.
const TILE = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 110"><rect width="160" height="110" fill="#f1f5f9"/><g font-family="Arial,sans-serif" text-anchor="middle" font-weight="700"><text x="80" y="55" font-size="28" fill="#dc2626">PDF</text><text x="80" y="78" font-size="12" fill="#334155">Tap to open</text></g></svg>',
)}`;

/** `blob:` covers a just-picked local file: it only fails to draw when it is not a picture. */
export const isPdfSource = (src) => /^(blob:|data:application\/pdf)|\.pdf($|[?#])/i.test(String(src || ""));

export function installPdfPreview(root = document) {
  root.addEventListener(
    "error",
    ({ target }) => {
      if (target?.tagName !== "IMG" || !isPdfSource(target.getAttribute("src"))) return;
      target.dataset.pdf = target.getAttribute("src");
      target.style.cursor = "pointer";
      target.src = TILE;
    },
    true, // image errors do not bubble
  );
  root.addEventListener(
    "click",
    (event) => {
      const img = event.target;
      // React may have reused this <img> for another picture since; only the tile opens a file.
      if (!img?.dataset?.pdf || img.getAttribute("src") !== TILE) return;
      event.preventDefault();
      event.stopPropagation();
      window.open(img.dataset.pdf, "_blank", "noopener");
    },
    true,
  );
}
