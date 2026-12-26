import express from "express";
import { authMiddleware, sellerProfileAuth } from "../../../../core/auth/auth.middleware.js";
import { requireRoles } from "../../../../core/roles/role.middleware.js";
import { upload } from "../../../../middleware/upload.js";
import { sendError } from "../../../../utils/response.js";
import {
  authRateLimiter,
  otpRequestRateLimiter,
  otpVerifyRateLimiter,
} from "../../../../middleware/rateLimit.js";
import {
  adjustSellerStockController,
  approveSellerReturnController,
  createSellerProductController,
  deleteSellerProductController,
  getSellerCategoryTreeController,
  getSellerEarningsController,
  getSellerNotificationsController,
  getSellerOrderInvoiceController,
  printSellerOrderKotController,
  getSellerOrdersController,
  getSellerProductByIdController,
  getSellerProductsController,
  getSellerProfileController,
  getSellerReturnsController,
  getSellerStatsController,
  getSellerWithdrawalSettingsController,
  getSellerStockHistoryController,
  markAllSellerNotificationsReadController,
  markSellerNotificationReadController,
  rejectSellerReturnController,
  requestSellerReturnPickupController,
  resendSellerOrderDispatchController,
  requestSellerOtpController,
  requestSellerWithdrawalController,
  updateSellerOrderStatusController,
  extendSellerPrepTimeController,
  reportSellerOrderDelayController,
  updateSellerProductController,
  updateSellerProfileController,
  updateSellerStoreStatusController,
  verifySellerOtpController,
  listSellerCouponsController,
  createSellerCouponController,
  updateSellerCouponController,
  deleteSellerCouponController,
  deleteSellerAccountController,
  bulkUploadSellerProductsController,
} from "../controllers/seller.controller.js";
import {
  downloadProductBulkTemplate,
  exportProductsSeller,
  bulkUploadProductsExcelController,
} from "../controllers/bulkImport.controller.js";
import { bulkUpload } from "../../../../middleware/bulkUpload.js";
import { bulkJobStatus } from "../../../common/bulkJob/bulkJob.js";
import {
  getSellerBusinessCategoriesController,
  updateSellerBusinessCategoriesController,
} from "../controllers/businessCategory.controller.js";
import * as outletsCtl from "../controllers/outlets.controller.js";
import { outletOrderScope } from "../middleware/outletOrderScope.js";
import { verificationHandlers } from "../../../../core/verification/verification.service.js";

const router = express.Router();
const sellerOnly = [authMiddleware, requireRoles("SELLER")];
const sellerProfileOnly = [sellerProfileAuth, requireRoles("SELLER")];
const otpRequestGuards = [authRateLimiter, otpRequestRateLimiter];
const otpVerifyGuards = [authRateLimiter, otpVerifyRateLimiter];
const productUpload = (req, res, next) => {
  upload.any()(req, res, (err) => {
    if (err) {
      if (err?.code === "LIMIT_FILE_SIZE") {
        return sendError(res, 400, "Each product image must be under 5MB");
      }
      if (err?.code === "LIMIT_FILE_COUNT") {
        return sendError(res, 400, "Too many images. Maximum 3 photos per variant.");
      }
      if (err?.code === "LIMIT_UNEXPECTED_FILE") {
        return sendError(
          res,
          400,
          "Unexpected image field. Use variant photos (max 3 per variant).",
        );
      }
      return sendError(res, 400, err.message || "Failed to upload product images");
    }

    // Controllers expect fields() shape: { fieldName: File[] }
    if (Array.isArray(req.files)) {
      req.files = req.files.reduce((grouped, file) => {
        const key = String(file?.fieldname || "").trim();
        if (!key) return grouped;
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(file);
        return grouped;
      }, {});
    } else if (!req.files || typeof req.files !== "object") {
      req.files = {};
    }

    next();
  });
};
const sellerProfileUpload = upload.fields([
  { name: "upiQrImage", maxCount: 1 },
  { name: "shopImage", maxCount: 1 },
  { name: "shopLicenseImage", maxCount: 1 },
  { name: "medicalLicenseImage", maxCount: 1 },
  { name: "fssaiImage", maxCount: 1 },
]);

router.post("/auth/request-otp", ...otpRequestGuards, requestSellerOtpController);
router.post("/auth/verify-otp", ...otpVerifyGuards, verifySellerOtpController);

router.get("/categories/tree", ...sellerOnly, getSellerCategoryTreeController);

router.get("/products", ...sellerOnly, getSellerProductsController);
router.get("/products/bulk-template", ...sellerOnly, downloadProductBulkTemplate);
router.get("/products/bulk-export", ...sellerOnly, exportProductsSeller);
router.get("/products/:productId", ...sellerOnly, getSellerProductByIdController);

router.post("/products", ...sellerOnly, productUpload, createSellerProductController);
router.post("/products/bulk", ...sellerOnly, upload.single("csvFile"), bulkUploadSellerProductsController);
router.get("/products/bulk-upload/:jobId", ...sellerOnly, bulkJobStatus);
router.post(
  "/products/bulk-upload",
  ...sellerOnly,
  bulkUpload.fields([{ name: "file", maxCount: 1 }, { name: "images", maxCount: 300 }]),
  bulkUploadProductsExcelController
);
router.put(
  "/products/:productId",
  ...sellerOnly,
  productUpload,
  updateSellerProductController,
);
router.delete("/products/:productId", ...sellerOnly, deleteSellerProductController);

router.get("/stock-history", ...sellerOnly, getSellerStockHistoryController);
router.post("/stock-adjustments", ...sellerOnly, adjustSellerStockController);

// Business categories = the cards the admin made in Fast Fav & More; the seller picks any number of them.
router.get("/business-categories", ...sellerProfileOnly, getSellerBusinessCategoriesController);
router.put("/business-categories", ...sellerProfileOnly, updateSellerBusinessCategoriesController);

router.get("/profile", ...sellerProfileOnly, getSellerProfileController);
const ownDocs = verificationHandlers("seller", (req) => req.user.userId);
router.get("/verification", ...sellerProfileOnly, ownDocs.get);
router.put("/verification/:key", ...sellerProfileOnly, ownDocs.save);
router.put(
  "/profile",
  ...sellerProfileOnly,
  sellerProfileUpload,
  updateSellerProfileController,
);
router.delete("/profile", ...sellerOnly, deleteSellerAccountController);
router.patch("/store-status", ...sellerOnly, updateSellerStoreStatusController);

// Ratings customers gave to this seller's products (the seller's average is built from them).
router.get("/ratings", ...sellerOnly, async (req, res, next) => {
  try {
    const { getOwnerRatings } = await import("../../../../core/ratings/orderRatings.service.js");
    const { sendResponse } = await import("../../../../utils/response.js");
    return sendResponse(res, 200, "Product ratings", await getOwnerRatings("seller", req.user.userId, req.query));
  } catch (error) {
    next(error);
  }
});

router.get("/notifications", ...sellerOnly, getSellerNotificationsController);
router.put(
  "/notifications/mark-all-read",
  ...sellerOnly,
  markAllSellerNotificationsReadController,
);
router.put(
  "/notifications/:notificationId/read",
  ...sellerOnly,
  markSellerNotificationReadController,
);

router.get("/orders", ...sellerOnly, outletsCtl.listOrdersController);
router.get("/orders/:orderId/invoice", ...sellerOnly, outletOrderScope, getSellerOrderInvoiceController);
router.post("/orders/:orderId/kot", ...sellerOnly, outletOrderScope, printSellerOrderKotController);
router.put("/orders/:orderId/status", ...sellerOnly, outletOrderScope, updateSellerOrderStatusController);
router.post("/orders/:orderId/prep-time", ...sellerOnly, outletOrderScope, extendSellerPrepTimeController);
router.post("/orders/:orderId/delay", ...sellerOnly, outletOrderScope, reportSellerOrderDelayController);
router.post("/orders/:orderId/resend-dispatch", ...sellerOnly, outletOrderScope, resendSellerOrderDispatchController);

router.get("/returns", ...sellerOnly, getSellerReturnsController);
router.put("/returns/:orderId/approve", ...sellerOnly, outletOrderScope, approveSellerReturnController);
router.put("/returns/:orderId/reject", ...sellerOnly, outletOrderScope, rejectSellerReturnController);
router.post("/returns/:orderId/request-pickup", ...sellerOnly, outletOrderScope, requestSellerReturnPickupController);

router.get("/earnings", ...sellerOnly, getSellerEarningsController);
router.get("/billing", ...sellerOnly, async (req, res, next) => {
  try {
    const { getSellerBuddyBilling } = await import("../../../common/statement/buddyBilling.service.js");
    const data = await getSellerBuddyBilling(req.user?.userId, req.query || {});
    return res.status(200).json({ success: true, message: "Buddy billing fetched", data });
  } catch (err) {
    next(err);
  }
});
router.get("/withdrawal-settings", ...sellerOnly, getSellerWithdrawalSettingsController);
router.post("/withdrawals", ...sellerOnly, requestSellerWithdrawalController);
router.get("/stats", ...sellerOnly, getSellerStatsController);

// Several outlets, one login: list / add / switch / on-off / fix a rejected one / copy products.
const outletUpload = upload.single("shopImage");
router.get("/outlets", ...sellerOnly, outletsCtl.listOutletsController);
router.post("/outlets", ...sellerOnly, outletUpload, outletsCtl.addOutletController);
router.post("/outlets/switch/:id", ...sellerOnly, outletsCtl.switchOutletController);
router.patch("/outlets/availability", ...sellerOnly, outletsCtl.allOutletsAvailabilityController);
router.patch("/outlets/:id/availability", ...sellerOnly, outletsCtl.outletAvailabilityController);
router.put("/outlets/planned", ...sellerOnly, upload.any(), outletsCtl.plannedOutletsController);
router.post("/outlets/copy-catalog", ...sellerOnly, outletsCtl.copyCatalogController);
router.get("/outlets/:id", ...sellerOnly, outletsCtl.getOutletForEditController);
router.put("/outlets/:id", ...sellerOnly, outletUpload, outletsCtl.resubmitOutletController);
router.delete("/outlets/:id", ...sellerOnly, outletsCtl.removeOutletController);

router.get("/coupons", ...sellerOnly, listSellerCouponsController);
router.post("/coupons", ...sellerOnly, createSellerCouponController);
router.put("/coupons/:id", ...sellerOnly, updateSellerCouponController);
router.delete("/coupons/:id", ...sellerOnly, deleteSellerCouponController);



export default router;
