import { sendResponse, sendError } from '../../../../utils/response.js';
import { sendStatement } from '../../../common/statement/statementPdf.js';
import { getRestaurantFinance, getRestaurantStatement } from '../services/restaurantFinance.service.js';
import { getRestaurantDashboard } from '../services/restaurantDashboard.service.js';

export const getRestaurantDashboardController = async (req, res, next) => {
    try {
        return sendResponse(res, 200, 'Dashboard fetched successfully', await getRestaurantDashboard(req.user.userId, req.query));
    } catch (error) {
        next(error);
    }
};

export const getRestaurantStatementController = async (req, res, next) => {
    try {
        const { name, ...statement } = await getRestaurantStatement(req.user.userId, req.query || {});
        return await sendStatement(res, req.query, statement, name);
    } catch (error) {
        next(error);
    }
};

export const getRestaurantFinanceController = async (req, res, next) => {
    try {
        const restaurantId = req.user?.userId;
        if (!restaurantId) return sendError(res, 401, 'Restaurant authentication required');

        const data = await getRestaurantFinance(restaurantId, req.query || {});
        // `sendResponse` already uses `data` as the top-level payload key.
        return sendResponse(res, 200, 'Finance fetched successfully', data);
    } catch (error) {
        next(error);
    }
};

