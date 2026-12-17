import { sendResponse, sendError } from '../../../utils/response.js';
import {
    parseWorkbookRows,
    buildImageMap,
    bulkCreateFoods,
    bulkCreateAddons,
    generateTemplateBuffer,
} from './bulkImport.service.js';
import { assertTemplateOwner } from './bulkImage.js';
import { respondBulk } from '../../common/bulkJob/bulkJob.js';

async function runBulkImport(req, res, next, { kind, isAdmin, restaurantId }) {
    try {
        const file = req.files?.file?.[0];
        if (!file) return sendError(res, 400, 'Excel file is required');
        const rows = await parseWorkbookRows(file.buffer);
        if (rows.length === 0) return sendError(res, 400, 'No data rows found in the excel file');
        const imagesMap = buildImageMap(req.files?.images || []);
        // Admin picks one restaurant in the panel; without it the sheet's "Restaurant Name" column is used.
        if (isAdmin) restaurantId = String(req.body?.restaurantId || '').trim() || undefined;
        if (restaurantId) await assertTemplateOwner(file.buffer, restaurantId, { required: isAdmin });
        const run = (tick) => (kind === 'food'
            ? bulkCreateFoods({ rows, imagesMap, isAdmin, restaurantId, dryRun: req.body?.dryRun === 'true', onProgress: tick })
            : bulkCreateAddons({ rows, imagesMap, isAdmin, restaurantId, onProgress: tick }));
        return await respondBulk(req, res, { message: 'Bulk upload processed', total: rows.length, run });
    } catch (error) {
        next(error);
    }
}

async function downloadTemplate(req, res, next, { kind, includeRestaurant, withItems = false }) {
    try {
        const restaurantId = includeRestaurant ? String(req.query?.restaurantId || '').trim() : req.user?.userId;
        if (withItems && !restaurantId) return sendError(res, 400, 'Select a restaurant first');
        const buffer = await generateTemplateBuffer({ kind, includeRestaurant, restaurantId: restaurantId || undefined, withItems });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${kind}-bulk-${withItems ? 'export' : 'upload-template'}.xlsx"`);
        res.send(Buffer.from(buffer));
    } catch (error) {
        next(error);
    }
}

// Admin: restaurant chosen per-row by "Restaurant Name" in the sheet.
export const bulkUploadFoodsAdmin = (req, res, next) =>
    runBulkImport(req, res, next, { kind: 'food', isAdmin: true });
export const bulkUploadAddonsAdmin = (req, res, next) =>
    runBulkImport(req, res, next, { kind: 'addon', isAdmin: true });
export const downloadFoodTemplateAdmin = (req, res, next) =>
    downloadTemplate(req, res, next, { kind: 'food', includeRestaurant: true });
export const exportFoodsAdmin = (req, res, next) =>
    downloadTemplate(req, res, next, { kind: 'food', includeRestaurant: true, withItems: true });
export const downloadAddonTemplateAdmin = (req, res, next) =>
    downloadTemplate(req, res, next, { kind: 'addon', includeRestaurant: true });

// Restaurant self-service: every row belongs to the authenticated restaurant.
export const bulkUploadFoodsRestaurant = (req, res, next) =>
    runBulkImport(req, res, next, { kind: 'food', isAdmin: false, restaurantId: req.user?.userId });
export const bulkUploadAddonsRestaurant = (req, res, next) =>
    runBulkImport(req, res, next, { kind: 'addon', isAdmin: false, restaurantId: req.user?.userId });
export const downloadFoodTemplateRestaurant = (req, res, next) =>
    downloadTemplate(req, res, next, { kind: 'food', includeRestaurant: false });
export const exportFoodsRestaurant = (req, res, next) =>
    downloadTemplate(req, res, next, { kind: 'food', includeRestaurant: false, withItems: true });
export const downloadAddonTemplateRestaurant = (req, res, next) =>
    downloadTemplate(req, res, next, { kind: 'addon', includeRestaurant: false });
