import { sendResponse } from '../../../../utils/response.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import {
    getPublicPageByKey,
    getAdminPageByKey,
    upsertLegalPage,
    upsertAboutPage
} from '../services/pageContent.service.js';

const parseKeyFromParam = (req) => String(req.params?.key || '').trim().toLowerCase();

export const getPublicPageController = async (req, res, next) => {
    try {
        const key = parseKeyFromParam(req);
        // Sellers have their own terms / privacy / support; other roles keep the shared key.
        const sellerKey = req.query?.role === 'seller' && ['terms', 'privacy', 'support'].includes(key);
        const result = await getPublicPageByKey(sellerKey ? `${key}_seller` : key);
        return sendResponse(res, 200, 'Page fetched successfully', result.data);
    } catch (error) {
        next(error);
    }
};

export const getAdminPageController = async (req, res, next) => {
    try {
        const key = parseKeyFromParam(req);
        const result = await getAdminPageByKey(key);
        return sendResponse(res, 200, 'Page fetched successfully', result.data);
    } catch (error) {
        next(error);
    }
};

export const upsertAdminPageController = async (req, res, next) => {
    try {
        const key = parseKeyFromParam(req);
        const updatedBy = req.user?.userId || null;

        if (key === 'about') {
            const result = await upsertAboutPage(req.body ?? {}, updatedBy);
            return sendResponse(res, 200, 'Page updated successfully', result.data);
        }
        const allowedLegalKeys = [
            'terms', 'terms_user', 'terms_restaurant', 'terms_delivery',
            'privacy', 'privacy_user', 'privacy_restaurant', 'privacy_delivery',
            'refund', 'shipping', 'cancellation',
            'terms_seller', 'privacy_seller', 'support_seller'
        ];
        if (allowedLegalKeys.includes(key)) {
            const result = await upsertLegalPage(key, req.body ?? {}, updatedBy);
            return sendResponse(res, 200, 'Page updated successfully', result.data);
        }
        throw new ValidationError('Invalid page key');
    } catch (error) {
        next(error);
    }
};

