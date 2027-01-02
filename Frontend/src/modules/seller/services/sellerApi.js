import axiosInstance from "@core/api/axios";
import { runBulkJob } from "../../../shared/utils/bulkJob.js";
import { getWithDedupe, invalidateCache } from "@core/api/dedupe";

const normalizeResponse = (response) => {
  const payload =
    response?.data?.result ??
    response?.data?.results ??
    response?.data?.data ??
    null;

  return {
    ...response,
    data: {
      ...response.data,
      result: payload,
      results: payload,
    },
  };
};

const call = (request) => request.then(normalizeResponse);

const bustSellerGetCache = (...prefixes) => {
  prefixes.forEach((prefix) => invalidateCache(prefix));
};

export const sellerApi = {
  requestOtp: (phone) =>
    call(axiosInstance.post("/seller/auth/request-otp", { phone })),

  getTerms: () => call(axiosInstance.get("/food/pages/terms?role=seller")),
  getPrivacy: () => call(axiosInstance.get("/food/pages/privacy?role=seller")),
  getSupport: () => call(axiosInstance.get("/food/pages/support?role=seller")),

  verifyOtp: (phone, otp) =>
    call(axiosInstance.post("/seller/auth/verify-otp", { phone, otp })),

  // In-flight + short TTL coalesce StrictMode/remount duplicate GETs.
  // Pass { forceRefresh: true } after mutations or intentional polls.
  getProducts: (params = {}, options = {}) =>
    call(
      getWithDedupe("/seller/products", params, {
        contextModule: "seller",
        ttl: 8000,
        ...options,
      }),
    ),

  getProductById: (productId) =>
    call(axiosInstance.get(`/seller/products/${String(productId)}`)),

  // Lookup a product by its SKU/Product ID for auto-fill
  lookupProductBySku: (sku) =>
    call(axiosInstance.get("/seller/catalog/lookup", { params: { sku } })),

  createProduct: (formData) =>
    call(
      axiosInstance.post("/seller/products", formData),
    ).then((res) => {
      bustSellerGetCache("/seller/products", "/seller/stats");
      return res;
    }),

  bulkUploadProducts: (formData) =>
    call(
      axiosInstance.post("/seller/products/bulk", formData),
    ).then((res) => {
      bustSellerGetCache("/seller/products", "/seller/stats");
      return res;
    }),

  getProductBulkTemplate: () =>
    axiosInstance.get("/seller/products/bulk-template", { responseType: "blob" }),

  getProductBulkExport: () =>
    axiosInstance.get("/seller/products/bulk-export", { responseType: "blob" }),

  // Raw response (not run through call()) so callers get the same
  // { data: { created, failed, totalRows } } shape as the food module's bulk upload.
  bulkUploadProductsExcel: (formData, config = {}) => {
    formData.append("async", "true");
    return runBulkJob({
      config,
      send: (cfg) => axiosInstance.post("/seller/products/bulk-upload", formData, { timeout: 600000, ...cfg }),
      poll: (id) => axiosInstance.get(`/seller/products/bulk-upload/${id}`),
    }).then((res) => {
      bustSellerGetCache("/seller/products", "/seller/stats"); // after the import, so the list shows the new products
      return res;
    });
  },

  updateProduct: (productId, formData) =>
    call(
      axiosInstance.put(`/seller/products/${String(productId)}`, formData),
    ).then((res) => {
      bustSellerGetCache("/seller/products", "/seller/stats");
      return res;
    }),

  deleteProduct: (productId) =>
    call(axiosInstance.delete(`/seller/products/${String(productId)}`)).then((res) => {
      bustSellerGetCache("/seller/products", "/seller/stats");
      return res;
    }),

  getCategoryTree: (options = {}) =>
    call(
      getWithDedupe("/seller/categories/tree", {}, {
        contextModule: "seller",
        ttl: 60000,
        ...options,
      }),
    ),

  getDashboard: (params = {}) => call(axiosInstance.get("/seller/stats", { params })),
  getStats: (range = "daily", options = {}) =>
    call(
      getWithDedupe("/seller/stats", { range }, {
        contextModule: "seller",
        ttl: 10000,
        ...options,
      }),
    ),

  // An owner with several outlets sees every outlet's orders in one list (each row carries outletName).
  getOrders: (params = {}, options = {}) =>
    call(
      getWithDedupe("/seller/orders", Number(localStorage.getItem("seller_outlet_count") || 1) > 1 ? { outlet: "all", ...params } : params, {
        contextModule: "seller",
        ttl: 10000,
        ...options,
      }),
    ),

  reportOrderDelay: (orderId, reason) =>
    call(axiosInstance.post(`/seller/orders/${String(orderId)}/delay`, { reason })),

  updateOrderStatus: (orderId, data = {}) =>
    call(
      axiosInstance.put(`/seller/orders/${String(orderId)}/status`, data),
    ).then((res) => {
      bustSellerGetCache("/seller/orders", "/seller/earnings", "/seller/stats", "/seller/returns");
      return res;
    }),

  getOrderKot: (orderId, width) =>
    call(axiosInstance.post(`/seller/orders/${String(orderId)}/kot`, { width })),

  extendPrepTime: (orderId, addMinutes) =>
    call(axiosInstance.post(`/seller/orders/${String(orderId)}/prep-time`, { addMinutes })),

  resendOrderDispatch: (orderId) =>
    call(axiosInstance.post(`/seller/orders/${String(orderId)}/resend-dispatch`)),

  getEarnings: (options = {}) =>
    call(
      getWithDedupe("/seller/earnings", {}, {
        contextModule: "seller",
        ttl: 10000,
        ...options,
      }),
    ),

  getProfile: (options = {}) =>
    call(
      getWithDedupe("/seller/profile", {}, {
        contextModule: "seller",
        ttl: 5000,
        ...options,
      }),
    ),

  getQuickZonesPublic: () => call(getWithDedupe("/quick-commerce/zones/public")),

  // Business categories: the cards the admin made in Fast Fav & More. The seller picks any number of them.
  // Several outlets, one login.
  getOutlets: () => call(axiosInstance.get("/seller/outlets")),
  addOutlet: (formData) => call(axiosInstance.post("/seller/outlets", formData)),
  switchOutlet: (id) => call(axiosInstance.post(`/seller/outlets/switch/${String(id)}`)),
  setStoreStatus: (isAcceptingOrders) => call(axiosInstance.patch("/seller/store-status", { isAcceptingOrders })),
  setOutletAvailability: (id, isAcceptingOrders) => call(axiosInstance.patch(`/seller/outlets/${String(id)}/availability`, { isAcceptingOrders })),
  setAllOutletsAvailability: (isAcceptingOrders) => call(axiosInstance.patch("/seller/outlets/availability", { isAcceptingOrders })),
  copyOutletCatalog: (fromSellerId, toSellerId) => call(axiosInstance.post("/seller/outlets/copy-catalog", { fromSellerId, toSellerId })),
  savePlannedOutlets: (formData) => call(axiosInstance.put("/seller/outlets/planned", formData)),
  removeOutlet: (id) => call(axiosInstance.delete(`/seller/outlets/${String(id)}`)),
  getOutletForEdit: (id) => call(axiosInstance.get(`/seller/outlets/${String(id)}`)),
  resubmitOutlet: (id, formData) => call(axiosInstance.put(`/seller/outlets/${String(id)}`, formData)),

  getBusinessCategories: () => call(axiosInstance.get("/seller/business-categories")),
  updateBusinessCategories: (categoryIds = []) =>
    call(axiosInstance.put("/seller/business-categories", { categoryIds })).then((res) => {
      bustSellerGetCache("/seller/profile");
      return res;
    }),

  updateProfile: (data = {}) =>
    call(
      axiosInstance.put("/seller/profile", data, data instanceof FormData
        ? { headers: { "Content-Type": "multipart/form-data" } }
        : undefined),
    ).then((res) => {
      bustSellerGetCache("/seller/profile");
      return res;
    }),

  adjustStock: (data = {}) =>
    call(axiosInstance.post("/seller/stock-adjustments", data)).then((res) => {
      bustSellerGetCache("/seller/products", "/seller/stock-history");
      return res;
    }),

  getStockHistory: (options = {}) =>
    call(
      getWithDedupe("/seller/stock-history", {}, {
        contextModule: "seller",
        ttl: 10000,
        ...options,
      }),
    ),

  getNotifications: (options = {}) =>
    call(
      getWithDedupe("/seller/notifications", {}, {
        contextModule: "seller",
        ttl: 8000,
        ...options,
      }),
    ),

  saveFcmToken: (token, platform = "web") => {
    if (!token) return Promise.reject(new Error("FCM token is required"));
    const path =
      platform === "mobile" ? "/fcm-tokens/mobile/save" : "/fcm-tokens/save";
    return call(axiosInstance.post(path, { token: String(token), platform }));
  },

  removeFcmToken: (token, platform = "web") => {
    if (!token) return Promise.reject(new Error("FCM token is required"));
    return call(
      axiosInstance.delete(`/fcm-tokens/remove/${encodeURIComponent(String(token))}`, {
        data: { token: String(token), platform },
      }),
    );
  },

  markNotificationRead: (id) =>
    call(axiosInstance.put(`/seller/notifications/${String(id)}/read`)),

  markAllNotificationsRead: () =>
    call(axiosInstance.put("/seller/notifications/mark-all-read")),

  requestWithdrawal: (data = {}) =>
    call(axiosInstance.post("/seller/withdrawals", data)).then((res) => {
      bustSellerGetCache("/seller/earnings", "/seller/withdrawal-settings");
      return res;
    }),
  getWithdrawalSettings: (options = {}) =>
    call(
      getWithDedupe("/seller/withdrawal-settings", {}, {
        contextModule: "seller",
        ttl: 30000,
        ...options,
      }),
    ),

  getReturns: (options = {}) =>
    call(
      getWithDedupe("/seller/returns", {}, {
        contextModule: "seller",
        ttl: 8000,
        ...options,
      }),
    ),

  approveReturn: (orderId, data = {}) =>
    call(
      axiosInstance.put(`/seller/returns/${String(orderId)}/approve`, data),
    ).then((res) => {
      bustSellerGetCache("/seller/returns", "/seller/earnings");
      return res;
    }),

  rejectReturn: (orderId, data = {}) =>
    call(
      axiosInstance.put(`/seller/returns/${String(orderId)}/reject`, data),
    ).then((res) => {
      bustSellerGetCache("/seller/returns");
      return res;
    }),

  requestReturnPickup: (orderId) =>
    call(
      axiosInstance.post(`/seller/returns/${String(orderId)}/request-pickup`),
    ).then((res) => {
      bustSellerGetCache("/seller/returns");
      return res;
    }),

  getCoupons: (options = {}) =>
    call(
      getWithDedupe("/seller/coupons", {}, {
        contextModule: "seller",
        ttl: 10000,
        ...options,
      }),
    ),
  createCoupon: (data = {}) => call(axiosInstance.post("/seller/coupons", data)).then((res) => {
    bustSellerGetCache("/seller/coupons");
    return res;
  }),
  updateCoupon: (couponId, data = {}) => call(axiosInstance.put(`/seller/coupons/${String(couponId)}`, data)).then((res) => {
    bustSellerGetCache("/seller/coupons");
    return res;
  }),
  deleteCoupon: (couponId) => call(axiosInstance.delete(`/seller/coupons/${String(couponId)}`)).then((res) => {
    bustSellerGetCache("/seller/coupons");
    return res;
  }),
  getRatings: (params = {}) => call(axiosInstance.get("/seller/ratings", { params })),
  deleteAccount: (reason) => call(axiosInstance.delete("/seller/profile", { data: reason ? { reason } : undefined })),
  getCODDeposits: () => call(axiosInstance.get("/seller/finance/cod-verification")),
  processCODDeposit: (id, formData) =>
    call(
      axiosInstance.post(`/seller/finance/cod-verification/${String(id)}/action`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      }),
    ),
};

export default sellerApi;
