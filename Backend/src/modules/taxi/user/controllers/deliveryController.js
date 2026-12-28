import {
  createDeliveryRecord,
  getActiveDeliveryForIdentity,
  getDeliveryById,
  getDeliveryQuote as getDeliveryQuoteBreakdown,
  listDeliveriesForIdentity,
} from '../services/deliveryService.js';

export const createDelivery = async (req, res) => {
  // Parcel cash (and legacy 'cod' payload) follow the admin-configured Taxi Cash / advance flow.
  if (['cod', 'cash'].includes(String(req.body?.paymentMethod || '').trim().toLowerCase())) {
    const { createCodDelivery } = await import('./rideController.js');
    return createCodDelivery(req, res);
  }
  const { pickup, drop, pickupAddress, dropAddress, fare, vehicleTypeId, vehicleTypeIds, vehicleIconType, vehicleIconUrl, paymentMethod, parcel, pickupStops, scheduledAt } = req.body;

  const delivery = await createDeliveryRecord({
    userId: req.auth.sub,
    pickup,
    drop,
    pickupAddress,
    dropAddress,
    fare,
    vehicleTypeId,
    vehicleTypeIds,
    vehicleIconType,
    vehicleIconUrl,
    paymentMethod,
    parcel,
    pickupStops,
    scheduledAt,
  });

  res.status(201).json({
    success: true,
    data: delivery,
  });
};

export const getDeliveryQuote = async (req, res) => {
  const { vehicleTypeId, pickup, drop, parcel, pickupStops } = req.body;

  const quote = await getDeliveryQuoteBreakdown({ vehicleTypeId, pickup, drop, parcel, pickupStops });

  res.json({
    success: true,
    data: quote,
  });
};

export const getMyActiveDelivery = async (req, res) => {
  const delivery = await getActiveDeliveryForIdentity({
    role: req.auth.role,
    entityId: req.auth.sub,
  });

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  res.json({
    success: true,
    data: delivery,
  });
};

export const getDelivery = async (req, res) => {
  const delivery = await getDeliveryById({
    deliveryId: req.params.deliveryId,
    role: req.auth.role,
    entityId: req.auth.sub,
  });

  res.json({
    success: true,
    data: delivery,
  });
};

export const listMyDeliveries = async (req, res) => {
  const deliveries = await listDeliveriesForIdentity({
    role: req.auth.role,
    entityId: req.auth.sub,
    limit: req.query.limit,
  });

  res.json({
    success: true,
    data: {
      results: deliveries,
      total: deliveries.length,
    },
  });
};
