import * as topRider from '../../orders/services/topRider.service.js';

const handle = (work) => async (req, res) => {
    try {
        return res.json({ success: true, data: await work(req) });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
};

// Mounted by both the Food and the Marketplace admin: the riders and the setting are shared.
export const topRiderHandlers = {
    get: handle(async (req) => ({
        settings: await topRider.getTopRiderSettings(),
        ...(await topRider.listRidersForTopRating(req.query)),
    })),
    saveSettings: handle(async (req) => ({ settings: await topRider.saveTopRiderSettings(req.body) })),
    setRider: handle(async (req) => {
        await topRider.setRiderTopRated(req.params.id, req.body?.topRated);
        return {};
    }),
};
