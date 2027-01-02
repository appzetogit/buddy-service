
import { ENABLE_DINING } from "@/shared/featureFlags"

export const adminSidebarMenu = [
  {
    type: "link",
    label: "Dashboard",
    path: "/admin/food",
    icon: "LayoutDashboard",
  },
  {
    type: "link",
    label: "Point of Sale",
    path: "/admin/food/point-of-sale",
    icon: "CreditCard",
  },
  {
    type: "section",
    label: "FOOD MANAGEMENT",
    items: [
      {
        type: "link",
        label: "Food Approval",
        path: "/admin/food/food-approval",
        icon: "CheckCircle2",
      },
      {
        type: "expandable",
        label: "Foods",
        icon: "Utensils",
        subItems: [
          { label: "Menu Manager", path: "/admin/food/menu-manager" },
          { label: "Restaurant Foods List", path: "/admin/food/foods" },
          { label: "Restaurant Addons List", path: "/admin/food/addons" },
        ],
      },
      {
        type: "expandable",
        label: "Categories",
        icon: "FolderTree",
        subItems: [{ label: "Category", path: "/admin/food/categories" }],
      },
      {
        type: "link",
        label: "Display Order",
        path: "/admin/food/display-order",
        icon: "FolderTree",
      },
      {
        type: "link",
        label: "Top Rated Riders",
        path: "/admin/food/top-riders",
        icon: "CheckCircle2",
      },
      // Moved into Delivery & Platform Fee > Partner tab.
      // { type: "link", label: "Driver Search Time", path: "/admin/food/driver-search-time", icon: "CheckCircle2" },
    ],
  },
  {
    type: "section",
    label: "RESTAURANT MANAGEMENT",
    items: [
      {
        type: "link",
        label: "Zone Setup",
        path: "/admin/food/zone-setup",
        icon: "MapPin",
      },
      {
        type: "expandable",
        label: "Restaurants",
        icon: "UtensilsCrossed",
        subItems: [
          { label: "Restaurants List", path: "/admin/food/restaurants" },
          { label: "New Joining Request", path: "/admin/food/restaurants/joining-request" },
          { label: "Restaurant Commission", path: "/admin/food/restaurants/commission" },
          { label: "Restaurant Reviews", path: "/admin/food/restaurants/reviews" },
          { label: "Restaurant Complaints", path: "/admin/food/restaurants/complaints" },
        ],
      },
    ],
  },
  {
    type: "section",
    label: "ORDER MANAGEMENT",
    items: [
      {
        type: "expandable",
        label: "Orders",
        icon: "FileText",
        subItems: [
          { label: "All", path: "/admin/food/orders/all" },
          { label: "Scheduled", path: "/admin/food/orders/scheduled" },
          { label: "Pending", path: "/admin/food/orders/pending" },
          { label: "Accepted", path: "/admin/food/orders/accepted" },
          { label: "Processing", path: "/admin/food/orders/processing" },
          { label: "Delayed (kitchen late)", path: "/admin/food/orders/delayed" },
          { label: "Food On The Way", path: "/admin/food/orders/food-on-the-way" },
          { label: "Delivered", path: "/admin/food/orders/delivered" },
          { label: "Cancelled", path: "/admin/food/orders/canceled" },
          { label: "Restaurant cancelled", path: "/admin/food/orders/restaurant-cancelled" },
          { label: "Payment Failed", path: "/admin/food/orders/payment-failed" },
          { label: "Refunded", path: "/admin/food/orders/refunded" },
          { label: "Offline Payments", path: "/admin/food/orders/offline-payments" },
        ],
      },
      {
        type: "link",
        label: "Order Refunds",
        path: "/admin/food/order-refunds/new",
        icon: "Receipt",
      },
      {
        type: "link",
        label: "Order Detect Delivery",
        path: "/admin/food/order-detect-delivery",
        icon: "Truck",
      },
    ],
  },
  {
    type: "section",
    label: "PROMOTIONS MANAGEMENT",
    items: [
      {
        type: "link",
        label: "Restaurant Coupons & Offers",
        path: "/admin/food/coupons",
        icon: "Gift",
      },
    ],
  },
  {
    type: "section",
    label: "REFERRAL & REWARDS",
    items: [
      { type: "link", label: "Referral Settings", path: "/admin/food/referral-settings", icon: "Gift" },
    ],
  },
  {
    type: "section",
    label: "GLOBAL SUPPORT MANAGEMENT",
    items: [
      {
        type: "link",
        label: "Global Support Tickets",
        path: "/admin/taxi/support/tickets",
        icon: "ShieldCheck",
      },
    ],
  },
  {
    type: "section",
    label: "CUSTOMER MANAGEMENT",
    items: [
      {
        type: "link",
        label: "Customers",
        path: "/admin/food/customers",
        icon: "Users",
      },
      {
        type: "link",
        label: "Support Tickets (User & Restaurant)",
        path: "/admin/food/support-tickets",
        icon: "MessageSquare",
      },
      { type: "link", label: "Chattings", path: "/admin/food/chattings", icon: "MessageSquare" },
      { type: "link", label: "Deleted Accounts", path: "/admin/food/deleted-accounts", icon: "Users" },
      { type: "link", label: "Launching Soon", path: "/admin/food/launching-soon", icon: "Settings" },
      { type: "link", label: "Service Coming Soon", path: "/admin/food/service-coming-soon", icon: "Clock" },
      { type: "link", label: "Crash Reports", path: "/admin/food/crash-reports", icon: "AlertTriangle" },
      { type: "link", label: "Item Ratings", path: "/admin/food/item-ratings", icon: "MessageSquare" },
    ],
  },
  {
    type: "section",
    label: "DELIVERYMAN MANAGEMENT",
    items: [
      { type: "link", label: "Delivery & Platform Fee", path: "/admin/food/fee-settings", icon: "DollarSign" },
      { type: "link", label: "Delivery boy Wallet", path: "/admin/food/delivery-boy-wallet", icon: "PiggyBank" },
      { type: "link", label: "Delivery Emergency Help", path: "/admin/food/delivery-emergency-help", icon: "Phone" },
      { type: "link", label: "Delivery Support Tickets", path: "/admin/food/delivery-support-tickets", icon: "MessageSquare" },
      {
        type: "expandable",
        label: "Deliveryman",
        icon: "Package",
        subItems: [
          { label: "New Join Request", path: "/admin/food/delivery-partners/join-request" },
          { label: "Deliveryman List", path: "/admin/food/delivery-partners" },
          { label: "Live Selfies (24h)", path: "/admin/food/delivery-partners/selfie-checks" },
          { label: "Live Drivers Map", path: "/admin/food/zone-setup/delivery-boy-view" },
          { label: "Deliveryman Reviews", path: "/admin/food/delivery-partners/reviews" },
          { label: "Bonus", path: "/admin/food/delivery-partners/bonus" },
          { label: "Earning Addon", path: "/admin/food/delivery-partners/earning-addon" },
          { label: "Earning Addon History", path: "/admin/food/delivery-partners/earning-addon-history" },
          { label: "Delivery Earning", path: "/admin/food/delivery-partners/earnings" },
        ],
      },
    ],
  },
  {
    type: "section",
    label: "PAYMENT SETTINGS",
    items: [
      { type: "link", label: "Cash on Delivery (COD)", path: "/admin/food/cod-settings", icon: "CreditCard" },
      { type: "link", label: "Premium Membership", path: "/admin/food/memberships", icon: "Crown" },
      { type: "link", label: "Rider Cash Limit", path: "/admin/food/rider-cash-limit", icon: "ShieldCheck" },
      { type: "link", label: "Cash Deposits", path: "/admin/food/cash-deposits", icon: "PiggyBank" },
    ],
  },
  {
    type: "section",
    label: "GIGS (RIDER SLOTS)",
    items: [
      { type: "link", label: "Gig Slots", path: "/admin/food/gigs/slots", icon: "Zap" },
      { type: "link", label: "Gig Bookings & Payouts", path: "/admin/food/gigs/bookings", icon: "Clock" },
      { type: "link", label: "Full Day Offer", path: "/admin/food/gigs/offer", icon: "Gift" },
      { type: "link", label: "Scheduled — Assign Driver", path: "/admin/food/gigs/scheduled", icon: "Clock" },
    ],
  },
  {
    type: "section",
    label: "HELP & SUPPORT",
    items: [
      { type: "link", label: "User Feedback", path: "/admin/food/contact-messages", icon: "Mail" },
      { type: "link", label: "Safety Emergency Reports", path: "/admin/food/safety-emergency-reports", icon: "AlertTriangle" },
    ],
  },
  {
    type: "section",
    label: "REPORT MANAGEMENT",
    items: [
      { type: "link", label: "Tax Report", path: "/admin/food/tax-report", icon: "Receipt" },
      {
        type: "expandable",
        label: "Restaurant Report",
        icon: "FileText",
        subItems: [{ label: "Restaurant Report", path: "/admin/food/restaurant-report" }],
      },
      {
        type: "expandable",
        label: "Customer Report",
        icon: "FileText",
        subItems: [{ label: "Feedback Experience", path: "/admin/food/customer-report/feedback-experience" }],
      },
    ],
  },
  {
    type: "section",
    label: "WITHDRAWAL MANAGEMENT",
    items: [
      { type: "link", label: "Restaurant Withdraws", path: "/admin/food/restaurant-withdraws", icon: "CreditCard" },
      { type: "link", label: "Delivery Withdrawal", path: "/admin/food/delivery-withdrawal", icon: "Wallet" },
    ],
  },
  {
    type: "section",
    label: "BANNER SETTINGS",
    items: [
      { type: "link", label: "Website Landing Page", path: "/admin/food/website-landing-page", icon: "Image" },
      { type: "link", label: "Landing Page Management", path: "/admin/food/hero-banner-management", icon: "Image" },
      { type: "link", label: "App Home Screen", path: "/admin/food/home-screen-management", icon: "LayoutDashboard" },
    ],
  },
  {
    type: "section",
    label: "DINING MANAGEMENT",
    // Dining is hidden everywhere for now (shared/featureFlags ENABLE_DINING); set it to true to bring this back.
    hidden: !ENABLE_DINING,
    items: [
      { type: "link", label: "Dining Banners", path: "/admin/food/dining-management", icon: "UtensilsCrossed" },
      { type: "link", label: "Dining List", path: "/admin/food/dining-list", icon: "FileText" },
      { type: "link", label: "Dining Category Request", path: "/admin/food/dining-requests", icon: "CheckCircle" },
    ],
  },
  {
    type: "section",
    label: "SYSTEM SETTINGS",
    items: [
      { type: "link", label: "Broadcast Notification", path: "/admin/food/broadcast-notification", icon: "Bell" },
      { type: "link", label: "Business Setup", path: "/admin/food/business-setup", icon: "Settings" },
    ],
  },
  {
    type: "section",
    label: "PAGES & SOCIAL MEDIA",
    items: [
      { type: "link", label: "About Us", path: "/admin/food/pages-social-media/about", icon: "Globe" },
      { type: "link", label: "Terms & Conditions", path: "/admin/food/pages-social-media/terms", icon: "FileText" },
      { type: "link", label: "Partner Policy (Onboarding)", path: "/admin/food/partner-policy", icon: "FileText" },
      { type: "link", label: "Privacy Policy", path: "/admin/food/pages-social-media/privacy", icon: "Lock" },
      { type: "link", label: "Seller Support", path: "/admin/food/pages-social-media/seller-support", icon: "MessageSquare" },
      { type: "link", label: "Refund Policy", path: "/admin/food/pages-social-media/refund", icon: "Receipt" },
      { type: "link", label: "Shipping Policy", path: "/admin/food/pages-social-media/shipping", icon: "Truck" },
      { type: "link", label: "Cancellation Policy", path: "/admin/food/pages-social-media/cancellation", icon: "X" },
    ],
  },
];
