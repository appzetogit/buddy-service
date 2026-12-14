import apiClient from "@/services/api/axios"
import { saveBlobAsFile } from "@shared/utils/fileDownload"

/**
 * Downloads the server's invoice PDF. The same file the apps get, so web and app never differ.
 * `audience` is the session that asks: "user" or "admin".
 */
export const downloadOrderInvoice = async (order, { service = "food", audience = "user" } = {}) => {
  const id = order?._id || order?.id || order?.orderId
  const base = {
    food: audience === "admin" ? "/food/admin/orders" : "/food/orders",
    quick: audience === "admin" ? "/quick-commerce/admin/orders" : "/quick-commerce/orders",
  }[service]
  const res = await apiClient.get(`${base}/${id}/invoice`, { responseType: "blob", contextModule: audience })
  const number = order?.orderId || order?.order_id || id
  await saveBlobAsFile(res.data, `Invoice-${number}.pdf`, { isPdf: true })
}
