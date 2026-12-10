import assert from 'node:assert/strict';
import { restaurantPrepForOrder, startPrepTimer, prepDelayMinutes } from './order-lifecycle.policy.js';

// restaurant's own prep time wins over dishes; dishes / default only when it has none
assert.equal(restaurantPrepForOrder({ estimatedDeliveryTimeMinutes: 20 }, [{ preparationTime: '40 mins' }]), 20);
assert.equal(restaurantPrepForOrder({}, [{ preparationTime: '40 mins' }, { preparationTime: '10' }]), 40);
assert.equal(restaurantPrepForOrder({ estimatedDeliveryTimeMinutes: 0 }, []), 15);

const t0 = new Date('2026-12-10T10:00:00Z');
const min = (n) => new Date(t0.getTime() + n * 60000);

// single restaurant with a pickup row: due = accept + prep
const order = { prepMinutes: 20, pickups: [{ prepMinutes: 20 }] };
startPrepTimer(order, order.pickups[0], undefined, t0);
assert.equal(order.prepStartedAt.getTime(), t0.getTime());
assert.equal(order.prepDueAt.getTime(), min(20).getTime());
// idempotent: accepting again later does not restart the clock
startPrepTimer(order, order.pickups[0], undefined, min(5));
assert.equal(order.prepDueAt.getTime(), min(20).getTime());

// delay: on time -> 0, past due and not ready -> counts up, ready late -> fixed
assert.equal(prepDelayMinutes(order, min(19)), 0);
assert.equal(prepDelayMinutes(order, min(20)), 0);
assert.equal(prepDelayMinutes(order, min(26)), 6);
assert.equal(prepDelayMinutes({ ...order, prepReadyAt: min(27) }, min(60)), 7);
assert.equal(prepDelayMinutes({ ...order, prepReadyAt: min(15) }, min(60)), 0);
assert.equal(prepDelayMinutes({}, min(60)), 0);

// order without a pickup row (legacy): falls back to the order's minutes
const legacy = { prepMinutes: 12, pickups: [] };
startPrepTimer(legacy, undefined, undefined, t0);
assert.equal(legacy.prepDueAt.getTime(), min(12).getTime());

// two restaurants: order is due when the slower one is
const multi = { prepMinutes: 25, pickups: [{ prepMinutes: 10 }, { prepMinutes: 25 }] };
startPrepTimer(multi, multi.pickups[0], undefined, t0);
startPrepTimer(multi, multi.pickups[1], undefined, min(2));
assert.equal(multi.prepStartedAt.getTime(), t0.getTime());
assert.equal(multi.prepDueAt.getTime(), min(27).getTime());

// restaurant typed minutes when confirming override
const typed = { prepMinutes: 20, pickups: [{ prepMinutes: 20 }] };
startPrepTimer(typed, typed.pickups[0], 8, t0);
assert.equal(typed.prepDueAt.getTime(), min(8).getTime());
console.log('prepTimer tests ok');
