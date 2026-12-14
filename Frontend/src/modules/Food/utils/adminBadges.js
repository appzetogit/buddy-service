// Which sidebar page shows which count from GET /food/admin/sidebar-badges.
// Keyed by path: labels such as "Support Tickets" repeat across Food, Marketplace and Taxi.
export const BADGE_KEY_BY_PATH = {
  "/admin/food/food-approval": "foodApprovals",
  "/admin/food/addons": "addons",
  "/admin/food/restaurants/joining-request": "restaurants",
  "/admin/food/restaurants/complaints": "restaurantComplaints",
  "/admin/food/orders/pending": "orders",
  "/admin/food/coupons": "restaurantCoupons",
  "/admin/food/dining-requests": "diningRequests",
  "/admin/food/support-tickets": "userSupportTickets",
  "/admin/food/delivery-support-tickets": "deliverySupportTickets",
  "/admin/food/delivery-partners/join-request": "deliveryPartners",
  "/admin/food/delivery-partners/earning-addon-history": "earningAddons",
  "/admin/food/safety-emergency-reports": "safetyReports",
  "/admin/food/restaurant-withdraws": "restaurantWithdrawals",
  "/admin/food/delivery-withdrawal": "deliveryWithdrawals",

  "/admin/quick-commerce/sellers/pending": "qcSellers",
  "/admin/quick-commerce/orders/pending": "qcOrders",
  "/admin/quick-commerce/returns": "qcReturns",
  "/admin/quick-commerce/withdrawals": "qcWithdrawals",
  "/admin/quick-commerce/support-tickets": "qcSupportTickets",
  "/admin/quick-commerce/seller-coupon-request": "qcCouponRequests",
  "/admin/quick-commerce/moderation": "qcReviews",

  "/admin/taxi/drivers/pending": "taxiPendingDrivers",
  "/admin/taxi/drivers/delete-requests": "taxiDeletionRequests",
  "/admin/taxi/drivers/wallet/withdrawals": "taxiWithdrawals",
  "/admin/taxi/support/tickets": "taxiSupportTickets",
  "/admin/taxi/safety": "taxiSos",
  "/admin/taxi/trips": "taxiTrips",
  "/admin/taxi/deliveries": "taxiDeliveries",
}

/**
 * The count for a menu entry: its own page, or the sum of everything under it (expandable item,
 * section, or whole menu). `prefix` limits a module total to that module's own pages, since a
 * menu may link to another module (Food lists the Taxi support tickets).
 */
export const badgeCount = (entry, badges = {}, prefix = "") => {
  if (Array.isArray(entry)) return entry.reduce((sum, child) => sum + badgeCount(child, badges, prefix), 0)
  const children = entry?.items || entry?.subItems
  if (children) return badgeCount(children, badges, prefix)
  const path = entry?.path || ""
  return path.startsWith(prefix) ? Number(badges[BADGE_KEY_BY_PATH[path]]) || 0 : 0
}
