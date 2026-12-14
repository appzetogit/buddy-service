import apiClient from "@/services/api/axios"
import { saveBlobAsFile } from "@shared/utils/fileDownload"

/**
 * Downloads the server's invoice PDF. The same file the apps get, so web and app never differ.
 * `audience` is the session that asks: "user", "admin", "restaurant" (food) or "seller" (quick).
 * Restaurant and seller get a copy with only their own items and earnings.
 */
export const downloadOrderInvoice = async (order, { service = "food", audience = "user" } = {}) => {
  const id = order?._id || order?.id || order?.orderId
  const base = {
    restaurant: "/food/restaurant/orders",
    seller: "/seller/orders",
    admin: service === "food" ? "/food/admin/orders" : "/quick-commerce/admin/orders",
    user: service === "food" ? "/food/orders" : "/quick-commerce/orders",
  }[audience]
  const res = await apiClient.get(`${base}/${id}/invoice`, { responseType: "blob", contextModule: audience })
  const number = order?.orderId || order?.order_id || id
  await saveBlobAsFile(res.data, `Invoice-${number}.pdf`, { isPdf: true })
}
