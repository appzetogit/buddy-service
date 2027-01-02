// Which sidebar page shows which count from GET /food/admin/sidebar-badges.
// Keyed by path: labels such as "Support Tickets" repeat across Food, Marketplace and Taxi.
export const BADGE_KEY_BY_PATH = {
  "/admin/food/food-approval": "foodApprovals",
  "/admin/food/categories": "foodCategories",
  "/admin/food/gigs/offer": "gigOffers",
  "/admin/food/gigs/scheduled": "gigScheduled",
  "/admin/food/customers": "newCustomers",
  "/admin/food/contact-messages": "newFeedback",
  "/admin/food/deleted-accounts": "newDeletedAccounts",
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

  "/admin/quick-commerce/categories/level2": "qcCategories",
  "/admin/quick-commerce/categories/sub": "qcCategories",
  "/admin/quick-commerce/products": "qcProducts",
  "/admin/quick-commerce/customers": "newQcCustomers",
  "/admin/quick-commerce/sellers/pending": "qcSellers",
  "/admin/quick-commerce/orders/pending": "qcOrders",
  "/admin/quick-commerce/returns": "qcReturns",
  "/admin/quick-commerce/withdrawals": "qcWithdrawals",
  "/admin/quick-commerce/support-tickets": "qcSupportTickets",
  "/admin/quick-commerce/seller-coupon-request": "qcCouponRequests",
  "/admin/quick-commerce/moderation": "qcReviews",

  "/admin/taxi/users": "newTaxiUsers",
  "/admin/taxi/drivers/pending": "taxiPendingDrivers",
  "/admin/taxi/drivers/delete-requests": "taxiDeletionRequests",
  "/admin/taxi/drivers/wallet/withdrawals": "taxiWithdrawals",
  "/admin/taxi/support/tickets": "taxiSupportTickets",
  "/admin/taxi/safety": "taxiSos",
  "/admin/taxi/trips": "taxiTrips",
  "/admin/taxi/deliveries": "taxiDeliveries",
}

const pageCounts = (entry, found) => {
  if (Array.isArray(entry)) entry.forEach((child) => pageCounts(child, found))
  else if (entry?.items || entry?.subItems) pageCounts(entry.items || entry.subItems, found)
  else if (BADGE_KEY_BY_PATH[entry?.path]) found.add(BADGE_KEY_BY_PATH[entry.path])
  return found
}

/**
 * The count for a menu entry: its own page, or everything under it (expandable item or section).
 * Two pages showing the same queue are counted once in their parent.
 */
export const badgeCount = (entry, badges = {}) =>
  [...pageCounts(entry, new Set())].reduce((sum, key) => sum + (Number(badges[key]) || 0), 0)

// Lists with no "pending" state show what arrived since this admin last opened them.
const NEW_SINCE_VISIT = [
  "newCustomers",
  "newFeedback",
  "newDeletedAccounts",
  "newQcCustomers",
  "newTaxiUsers",
]
const SEEN_STORAGE_KEY = "admin_badges_seen"

const readSeen = () => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_STORAGE_KEY)) || {}
  } catch {
    return {}
  }
}

/** Last-visit time per list, sent with the badge request. A list never seen starts from now. */
export const seenParams = () => {
  const seen = readSeen()
  const missing = NEW_SINCE_VISIT.filter((key) => !seen[key])
  if (missing.length) {
    missing.forEach((key) => { seen[key] = new Date().toISOString() })
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(seen))
  }
  return seen
}

/** Returns true when `path` is such a list, after recording the visit. */
export const markSeen = (path) => {
  const key = BADGE_KEY_BY_PATH[path]
  if (!NEW_SINCE_VISIT.includes(key)) return false
  localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify({ ...readSeen(), [key]: new Date().toISOString() }))
  return true
}
