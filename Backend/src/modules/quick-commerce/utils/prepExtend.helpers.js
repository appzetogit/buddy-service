import { MAX_EXTRA_PREP_MINUTES, MAX_EXTRA_PREP_STEP, shiftCustomerEta } from '../../food/orders/services/order-lifecycle.policy.js';

export { MAX_EXTRA_PREP_MINUTES, MAX_EXTRA_PREP_STEP };

/**
 * Seller adds `add` minutes to its own part of a marketplace order. Per store on a multi-store
 * order; the order carries the largest extra (the slowest store decides when the customer gets it).
 * Mutates order (+ stop) and returns how many minutes the customer's promised time moved.
 * Throws a plain Error with `.code` = 'STEP' | 'LIMIT' for the caller to turn into a 400.
 */
export function applyPrepExtension(order, stop, add) {
  if (!Number.isInteger(add) || add === 0 || Math.abs(add) > MAX_EXTRA_PREP_STEP) {
    throw Object.assign(new Error(`addMinutes must be a whole number from 1 to ${MAX_EXTRA_PREP_STEP} (negative takes time back)`), { code: 'STEP' });
  }
  const target = stop || order;
  const already = Number(target.prepExtraMinutes) || 0;
  if (add < 0 && already + add < 0) {
    throw Object.assign(new Error(already ? `Only ${already} minutes can be taken back` : 'No extra time to take back'), { code: 'LIMIT' });
  }
  if (already + add > MAX_EXTRA_PREP_MINUTES) {
    throw Object.assign(new Error(`Only ${MAX_EXTRA_PREP_MINUTES - already} more minutes can be added to this order`), { code: 'LIMIT' });
  }
  const before = Number(order.prepExtraMinutes) || 0;
  target.prepExtraMinutes = already + add;
  order.prepExtraMinutes = stop
    ? Math.max(...(order.pickups || []).map((p) => Number(p.prepExtraMinutes) || 0))
    : already + add;
  const delta = order.prepExtraMinutes - before;
  if (delta < 0) {
    // taking time back: the customer's promised time comes back by the same amount
    const back = -delta;
    if (Number(order.estimatedTime) > 0) order.estimatedTime = Math.max(1, Number(order.estimatedTime) - back);
    const label = String(order.deliveryTime || '').trim();
    if (/^\d+(\s*[-–]\s*\d+)?\s*(min|mins|minutes)?$/i.test(label)) {
      order.deliveryTime = label.replace(/\d+/g, (n) => String(Math.max(1, Number(n) - back)));
    }
  }
  if (delta > 0) {
    // QC orders may carry only the text label ("10 mins"): take the minutes from it so the shift has a base.
    if (!(Number(order.estimatedTime) > 0)) {
      const n = parseInt(String(order.deliveryTime || '').match(/\d+/)?.[0] || '', 10);
      if (n > 0) order.estimatedTime = n;
    }
    if (Number(order.estimatedTime) > 0) shiftCustomerEta(order, delta);
  }
  return delta;
}
