import * as wait from '../../orders/services/dispatchWait.service.js';

// Mounted by both the Food and the Marketplace admin: one shared setting.
export const dispatchWaitHandlers = {
    get: async (req, res) => {
        try {
            return res.json({ success: true, data: { settings: await wait.getDispatchWaitSettings() } });
        } catch (error) {
            return res.status(error.statusCode || 500).json({ success: false, message: error.message });
        }
    },
    save: async (req, res) => {
        try {
            return res.json({ success: true, data: { settings: await wait.saveDispatchWaitSettings(req.body) } });
        } catch (error) {
            return res.status(error.statusCode || 500).json({ success: false, message: error.message });
        }
    },
};
