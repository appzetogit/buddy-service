import assert from "node:assert/strict"
import { jsPDF } from "jspdf"
import autoTable from "jspdf-autotable"
import { buildOrderReceipt, receiptBillRows, receiptPaymentLabel } from "./orderReceiptPdf.js"

const order = {
  orderId: "FOD-1522032377", restaurantName: "Tanu's Restaurant", customerName: "Vishal Patel",
  customerAddress: { street: "17/C Ring Road", city: "Indore", state: "Madhya Pradesh", zipCode: "452001" },
  createdAt: "2026-12-16T11:28:00Z", paymentMethod: "razorpay", payment: { status: "paid" },
  items: [{ name: "Darjeeling Tea", quantity: 1, price: 49 }], pricing: { subtotal: 49, deliveryFee: 20, total: 69 },
  restaurantNote: "Less sugar",
}
assert.equal(receiptPaymentLabel(order), "Paid Online")
assert.equal(receiptPaymentLabel({ paymentMethod: "cash" }), "Cash on Delivery")
assert.deepEqual(receiptBillRows(order), [["Item total", "Rs. 49.00"], ["Delivery fee", "Rs. 20.00"]])
const doc = buildOrderReceipt(jsPDF, autoTable, order)
assert.equal(doc.getNumberOfPages(), 1)
assert.ok(!doc.output().includes("\u20b9"))
const long = buildOrderReceipt(jsPDF, autoTable, { ...order, items: Array(60).fill(order.items[0]) })
assert.ok(long.getNumberOfPages() > 1)
if (process.argv[2]) (await import("node:fs")).writeFileSync(process.argv[2], Buffer.from(doc.output("arraybuffer")))
console.log("receipt tests ok")
assert.equal(receiptPaymentLabel({ paymentMethod: "cash", fulfillment: "pickup" }), "Cash at Counter")
// restaurant figures: commission is shown so the rows add up to the total
assert.deepEqual(receiptBillRows({ pricing: { subtotal: 100, restaurantCommission: 10, total: 90 } }),
  [["Item total", "Rs. 100.00"], ["Commission", "- Rs. 10.00"]])
const pickup = buildOrderReceipt(jsPDF, autoTable, { ...order, fulfillment: "pickup", status: "DELIVERED" }).output()
assert.ok(pickup.includes("Customer Self Pickup") && pickup.includes("Delivered") && !pickup.includes("Ring Road"))
console.log("receipt detail tests ok")
