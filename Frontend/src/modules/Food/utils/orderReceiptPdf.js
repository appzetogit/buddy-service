// A4 order receipt for the restaurant panel. jsPDF's built-in fonts have no "₹" glyph
// (it prints as "¹" with spaced-out letters), so money is written as "Rs.".
const GREEN = [22, 163, 74]
const INK = [20, 20, 20]
const GREY = [100, 100, 100]

const money = (n) => `Rs. ${(Number(n) || 0).toFixed(2)}`
const when = (d) =>
  new Date(d || Date.now()).toLocaleString("en-IN", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
  })

export const receiptPaymentLabel = (order) => {
  const method = String(order.paymentMethod || order.payment?.method || "").toLowerCase()
  if (method === "cash" || method === "cod") return order.fulfillment === "pickup" ? "Cash at Counter" : "Cash on Delivery"
  const status = String(order.payment?.status || "").toLowerCase()
  if (["paid", "captured", "success"].includes(status)) return "Paid Online"
  return method ? "Online Payment" : "Pending"
}

export const receiptBillRows = (order) => {
  const p = order.pricing || {}
  const itemTotal = (order.items || []).reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 1), 0)
  const rows = [["Item total", money(p.subtotal ?? itemTotal)]]
  const add = (label, value, sign = "") => {
    if (Number(value) > 0) rows.push([label, `${sign}${money(value)}`])
  }
  add("Packaging", p.packagingFee)
  add("Delivery fee", p.deliveryFee)
  add("Platform fee", p.platformFee)
  add("Taxes (GST)", p.tax)
  add("Commission", p.restaurantCommission, "- ")
  add("Discount", p.discount, "- ")
  return rows
}

export function buildOrderReceipt(jsPDF, autoTable, order, { brand = "Buddy", logo = null, codLines = [] } = {}) {
  const doc = new jsPDF({ unit: "mm", format: "a4" })
  const L = 15
  const R = 195
  const text = (value, x, y, { size = 10, bold = false, color = INK, align = "left" } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal")
    doc.setFontSize(size)
    doc.setTextColor(...color)
    doc.text(value, x, y, { align })
  }
  const wrap = (value, width, size = 10) => {
    doc.setFontSize(size)
    return doc.splitTextToSize(String(value), width)
  }
  let y = 0
  const room = (height) => {
    if (y + height > 275) {
      doc.addPage()
      y = 20
    }
  }

  // brand band
  doc.setFillColor(...GREEN)
  doc.rect(0, 0, 210, 32, "F")
  let brandX = L
  if (logo) {
    try {
      const { width, height } = doc.getImageProperties(logo)
      const w = Math.min(34, (18 * width) / height)
      const h = (w * height) / width
      doc.setFillColor(255, 255, 255)
      doc.roundedRect(L, 6, w + 4, 20, 2, 2, "F")
      doc.addImage(logo, L + 2, 6 + (20 - h) / 2, w, h)
      brandX = L + w + 9
    } catch {
      // an unreadable logo must not stop the receipt
    }
  }
  const white = [255, 255, 255]
  text(brand, brandX, 17, { size: 20, bold: true, color: white })
  text("sooperbuddy.in", brandX, 24, { size: 9, color: white })
  text("ORDER RECEIPT", R, 15, { size: 14, bold: true, color: white, align: "right" })
  text(String(order.orderId || "N/A"), R, 23, { size: 11, color: white, align: "right" })

  y = 44
  text(String(order.restaurantName || "Restaurant"), L, y, { size: 16, bold: true })
  y += 5
  doc.setDrawColor(220, 220, 220)
  doc.line(L, y, R, y)
  y += 8

  // order details | customer
  const top = y
  text("ORDER DETAILS", L, y, { size: 9, bold: true, color: GREEN })
  const details = [
    ["Order ID", order.orderId || "N/A"],
    ["Date", when(order.createdAt)],
    ["Type", order.fulfillment === "pickup" ? "Customer Self Pickup" : "Home Delivery"],
    ["Payment", receiptPaymentLabel(order)],
  ]
  const status = String(order.orderStatus || order.status || "").replace(/_/g, " ").toLowerCase()
  if (status) details.push(["Status", status.replace(/\b\w/g, (c) => c.toUpperCase())])
  details.forEach(([label, value]) => {
    y += 6
    text(label, L, y, { color: GREY })
    text(String(value), L + 22, y, { bold: true, size: 10 })
  })
  codLines.forEach((line) => {
    y += 6
    text(line, L, y, { size: 9 })
  })
  const leftEnd = y

  y = top
  const a = order.customerAddress || {}
  // nothing is delivered in self pickup, so no address belongs on that receipt
  const address = order.fulfillment === "pickup"
    ? ""
    : [a.street, a.additionalDetails, a.city, a.state, a.zipCode].filter(Boolean).join(", ") || a.formattedAddress || a.address || ""
  if (order.customerName || address) {
    text("CUSTOMER", 115, y, { size: 9, bold: true, color: GREEN })
    if (order.customerName) {
      y += 6
      text(String(order.customerName), 115, y, { bold: true })
    }
    if (address) {
      wrap(address, 80).forEach((line) => {
        y += 5
        text(line, 115, y, { color: GREY })
      })
    }
  }
  y = Math.max(y, leftEnd) + 8

  autoTable(doc, {
    startY: y,
    margin: { left: L, right: 15 },
    head: [["Item", "Qty", "Price", "Amount"]],
    body: (order.items || []).map((item) => {
      const qty = Number(item.quantity) || 1
      const name = [item.name || "Item", item.variantName && `(${item.variantName})`].filter(Boolean).join(" ")
      return [name, qty, money(item.price), money((Number(item.price) || 0) * qty)]
    }),
    theme: "striped",
    styles: { fontSize: 10, cellPadding: 3, textColor: INK },
    headStyles: { fillColor: GREEN, textColor: 255, fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 90 },
      1: { cellWidth: 20, halign: "center" },
      2: { cellWidth: 35, halign: "right" },
      3: { cellWidth: 35, halign: "right" },
    },
    // column titles line up with the values under them
    didParseCell: (cell) => {
      if (cell.section === "head") cell.cell.styles.halign = ["left", "center", "right", "right"][cell.column.index]
    },
  })
  y = doc.lastAutoTable.finalY + 8

  const rows = receiptBillRows(order)
  room(rows.length * 6 + 16)
  rows.forEach(([label, value]) => {
    text(label, 125, y, { color: GREY })
    text(value, R - 3, y, { align: "right" })
    y += 6
  })
  doc.setFillColor(...GREEN)
  doc.roundedRect(120, y - 2, 75, 11, 1.5, 1.5, "F")
  text("TOTAL", 125, y + 5.2, { size: 13, bold: true, color: white })
  text(money(order.pricing?.total ?? order.total), R - 3, y + 5.2, { size: 13, bold: true, color: white, align: "right" })
  y += 19

  const notes = [
    ["Note for Restaurant", order.restaurantNote],
    ["Note for Delivery", order.note],
    ["Cutlery", order.sendCutlery === false ? "Do not send cutlery" : "Send cutlery"],
  ]
  notes.forEach(([label, value]) => {
    if (!value) return
    const lines = wrap(value, 130)
    room(lines.length * 5 + 3)
    text(`${label}:`, L, y, { bold: true })
    lines.forEach((line) => {
      text(line, L + 42, y)
      y += 5
    })
    y += 2
  })

  room(20)
  y += 6
  doc.line(L, y, R, y)
  y += 8
  text(`Thank you for ordering with ${brand}!`, 105, y, { size: 11, bold: true, color: GREEN, align: "center" })
  y += 6
  text(`Generated on ${when()}`, 105, y, { size: 8, color: GREY, align: "center" })

  return doc
}
