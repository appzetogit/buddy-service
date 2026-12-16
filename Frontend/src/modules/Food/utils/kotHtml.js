// The printable page for a KOT returned by the API. Plain string building so it can be tested without React.
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

// printable area of each roll; 2.5mm monospace fits exactly 32 / 48 characters in it
const PRINTABLE_MM = { 58: 48, 80: 72 }

export function kotHtml(kot) {
  const paper = kot.width === 58 ? 58 : 80
  const rows = kot.lines
    .map((l) => `<div class="${l.style === "bold" ? "b" : ""}">${esc(l.text) || "&nbsp;"}</div>`)
    .join("")
  return `<!doctype html><html><head><meta charset="utf-8"><title>KOT ${esc(kot.orderId)}</title><style>
@page { margin: 0; }
html, body { margin: 0; padding: 0; width: ${paper}mm; color: #000; background: #fff; }
#kot { width: ${PRINTABLE_MM[paper]}mm; margin: 0 auto; padding: 2mm 0 6mm; font: 2.45mm/1.35 "Courier New", Consolas, monospace; }
#kot div { white-space: pre; }
#kot .b { font-weight: 700; }
</style></head><body><div id="kot">${rows}</div></body></html>`
}
