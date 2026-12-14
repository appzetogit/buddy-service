/**
 * "Delete" in the admin order lists hides the order there and nowhere else: the record, its payments
 * and the earnings reports stay. Same rule as taxi trips (`adminDeletedAt`).
 */
const FINISHED = /^(delivered|cancelled|cancelled_by_\w+|rejected_by_restaurant)$/i;

/** A running order must be cancelled first, or its rider and refund would be left hanging. */
export const canHideOrder = (order) =>
    FINISHED.test(order?.orderStatus || '')
    || ['DELIVERED', 'CANCELLED'].includes(order?.workflowStatus)
    || order?.payment?.status === 'failed';

export const HIDE_REFUSED = 'Cancel this order first - only delivered or cancelled orders can be deleted';

export const hideOrder = (Model, order, adminId) =>
    Model.updateOne(
        { _id: order._id },
        { $set: { adminDeletedAt: new Date(), adminDeletedBy: adminId ? String(adminId) : 'admin' } },
    );
