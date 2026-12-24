import { sendResponse, sendError } from '../../../../utils/response.js';
import {
    parseWorkbookRows,
    buildImageMap,
    bulkCreateSellerProducts,
    generateSellerTemplateBuffer
} from '../services/bulkImport.service.js';
import { assertTemplateOwner } from '../../../food/shared/bulkImage.js';
import { respondBulk } from '../../../common/bulkJob/bulkJob.js';

const sellerScope = (req) => req.user?.userId;

export async function downloadProductBulkTemplate(req, res, next, withItems = false, admin = false) {
    try {
        // Admin route passes ?sellerId= (none = the common template); a seller always gets their own.
        const buffer = await generateSellerTemplateBuffer(admin ? String(req.query?.sellerId || '').trim() || undefined : sellerScope(req), { withItems, admin });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="product-bulk-${withItems ? 'export' : 'upload-template'}.xlsx"`);
        res.send(Buffer.from(buffer));
    } catch (error) {
        next(error);
    }
}

export const exportProductsSeller = (req, res, next) => downloadProductBulkTemplate(req, res, next, true);

export async function bulkUploadProductsExcelController(req, res, next) {
    try {
        const sellerId = sellerScope(req);
        const file = req.files?.file?.[0];
        if (!file) return sendError(res, 400, 'Excel file is required');
        await assertTemplateOwner(file.buffer, sellerId);
        const rows = await parseWorkbookRows(file.buffer);
        if (rows.length === 0) return sendError(res, 400, 'No data rows found in the excel file');
        const imagesMap = buildImageMap(req.files?.images || []);
        return await respondBulk(req, res, {
            message: 'Bulk product upload processed',
            total: rows.length,
            run: (tick) => bulkCreateSellerProducts({ rows, imagesMap, sellerId, dryRun: req.body?.dryRun === 'true', onProgress: tick }),
        });
    } catch (error) {
        next(error);
    }
}

// Admin: same flow, but the seller is the one the admin picked (form field), not the authenticated user.
export async function downloadProductBulkTemplateAdmin(req, res, next) {
    return downloadProductBulkTemplate(req, res, next, false, true);
}

export async function exportProductsAdmin(req, res, next) {
    if (!String(req.query?.sellerId || '').trim()) return sendError(res, 400, 'sellerId is required');
    return downloadProductBulkTemplate(req, res, next, true, true);
}

export async function bulkUploadProductsExcelAdminController(req, res, next) {
    try {
        // No seller picked = the common template: every row names its seller in "Seller ID".
        const sellerId = String(req.body?.sellerId || '').trim() || undefined;
        const file = req.files?.file?.[0];
        if (!file) return sendError(res, 400, 'Excel file is required');
        if (sellerId) await assertTemplateOwner(file.buffer, sellerId, { required: true });
        const rows = await parseWorkbookRows(file.buffer);
        if (rows.length === 0) return sendError(res, 400, 'No data rows found in the excel file');
        const imagesMap = buildImageMap(req.files?.images || []);
        return await respondBulk(req, res, {
            message: 'Bulk product upload processed',
            total: rows.length,
            run: (tick) => bulkCreateSellerProducts({ rows, imagesMap, sellerId, dryRun: req.body?.dryRun === 'true', isAdmin: true, onProgress: tick }),
        });
    } catch (error) {
        next(error);
    }
}
