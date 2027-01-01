import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { FoodRestaurant } from '../src/modules/food/restaurant/models/restaurant.model.js';

// Run only the phone/name normalisation hook (the other validate hooks need a database).
const runDerived = (doc) => new Promise((resolve, reject) => {
  const hook = FoodRestaurant.schema.s.hooks._pres.get('validate').find((h) => h.fn.name === 'normalizeDerivedFields');
  hook.fn.call(doc, (err) => (err ? reject(err) : resolve()));
});

const base = { restaurantName: 'A', ownerName: 'Owner', ownerPhone: '+91 98765 43210', pureVegRestaurant: false };

test('main restaurant keeps the unique phone keys', async () => {
  const d = new FoodRestaurant(base);
  await runDerived(d);
  assert.equal(d.ownerPhoneLast10, '9876543210');
});

test('outlet does not hold the unique phone keys, so one owner phone can have many outlets', async () => {
  const d = new FoodRestaurant({ ...base, restaurantName: 'B', parentRestaurantId: new mongoose.Types.ObjectId() });
  await runDerived(d);
  assert.equal(d.ownerPhoneLast10, undefined);
  assert.equal(d.ownerPhoneDigits, undefined);
  assert.equal(d.ownerPhone, '+91 98765 43210');
});

// ---- service logic with the database calls stubbed ----
import { getOutletIds, assertSameGroup, addOutlet, groupOutlets } from '../src/modules/food/restaurant/services/outlets.service.js';
import { outletOrderScope } from '../src/modules/food/restaurant/middleware/outletOrderScope.js';
import { FoodOrder } from '../src/modules/food/orders/models/order.model.js';

const id = () => new mongoose.Types.ObjectId();
const chain = (v) => ({ select: () => chain(v), sort: () => chain(v), lean: async () => v, then: (r) => r(v) });
const main = { _id: id(), restaurantName: 'A', status: 'approved', ownerName: 'O', ownerPhone: '9876543210', accountNumber: '123', ifscCode: 'X1', zoneId: id(), location: { city: 'Delhi' } };
const outletB = { _id: id(), parentRestaurantId: main._id };
const stranger = { _id: id() };

function stubDb(t) {
  const docs = [main, outletB, stranger];
  t.mock.method(FoodRestaurant, 'findById', (i) => chain(docs.find((d) => String(d._id) === String(i)) || null));
  t.mock.method(FoodRestaurant, 'find', (q) => {
    const ids = (q.$or || []).map((c) => String(c._id || c.parentRestaurantId));
    return chain(docs.filter((d) => ids.includes(String(d._id)) || ids.includes(String(d.parentRestaurantId))));
  });
  t.mock.method(FoodRestaurant, 'findOne', () => chain(null));
}

test('outlet ids = main + its outlets, from any of them', async (t) => {
  stubDb(t);
  const fromMain = (await getOutletIds(main._id)).sort();
  const fromOutlet = (await getOutletIds(outletB._id)).sort();
  assert.deepEqual(fromMain, [String(main._id), String(outletB._id)].sort());
  assert.deepEqual(fromOutlet, fromMain);
});

test('an owner cannot reach another owner\'s outlet', async (t) => {
  stubDb(t);
  await assert.rejects(() => assertSameGroup(main._id, stranger._id), /does not belong/);
  await assert.doesNotReject(() => assertSameGroup(outletB._id, main._id));
});

test('new outlet copies owner/bank/zone from main, is linked and waits for approval', async (t) => {
  stubDb(t);
  let saved;
  t.mock.method(FoodRestaurant, 'create', async (d) => { saved = d; return { _id: id(), ...d }; });
  await addOutlet(outletB._id, { restaurantName: ' Branch C ' });
  assert.equal(saved.parentRestaurantId.toString(), String(main._id));
  assert.equal(saved.restaurantName, 'Branch C');
  assert.equal(saved.accountNumber, '123');
  assert.equal(saved.zoneId, main.zoneId);
  assert.equal(saved.status, 'pending');
  assert.equal(saved.isAcceptingOrders, false);
  await assert.rejects(() => addOutlet(main._id, { restaurantName: '  ' }), /name is required/);
});

test('grouping refuses a main that is itself an outlet', async (t) => {
  stubDb(t);
  await assert.rejects(() => groupOutlets(outletB._id, [String(stranger._id)]), /itself an outlet/);
});

test('acting on a sibling outlet\'s order runs as that outlet; foreign orders are untouched', async (t) => {
  stubDb(t);
  const run = async (orderRestaurant) => {
    t.mock.method(FoodOrder, 'findOne', () => chain({ restaurantId: orderRestaurant, pickups: [] }));
    const req = { params: { orderId: 'ORD1' }, user: { userId: String(main._id), role: 'RESTAURANT' } };
    await outletOrderScope(req, {}, () => {});
    return req.user.userId;
  };
  assert.equal(await run(outletB._id), String(outletB._id));
  assert.equal(await run(stranger._id), String(main._id));
});

import { createRestaurant } from '../src/modules/food/restaurant/services/restaurantCreation.service.js';

test('admin-created restaurant: same phone is refused, but allowed as an outlet of that owner', async (t) => {
  t.mock.method(FoodRestaurant, 'findOne', () => chain({ _id: main._id }));
  let saved;
  t.mock.method(FoodRestaurant, 'create', async (d) => { saved = d; return d; });
  const input = { restaurantName: 'X', ownerName: 'O', ownerPhone: '9876543210' };
  await assert.rejects(() => createRestaurant({ ...input }), /already|registered/i);
  await createRestaurant({ ...input, parentRestaurantId: main._id });
  assert.equal(String(saved.parentRestaurantId), String(main._id));
});

test('admin-made outlet: own name/pictures, approved at once, owner data from main', async (t) => {
  stubDb(t);
  let saved;
  t.mock.method(FoodRestaurant, 'create', async (d) => { saved = d; return { _id: id(), ...d }; });
  await addOutlet(main._id, { restaurantName: 'Mava', profileImage: 'p.jpg', menuImages: ['m1.jpg', { url: 'm2.jpg' }] }, { byAdmin: true });
  assert.equal(saved.status, 'approved');
  assert.equal(saved.isAcceptingOrders, false, 'orders stay off until the restaurant goes online itself');
  assert.equal(new FoodRestaurant({}).isAcceptingOrders, false);
  assert.equal(saved.profileImage, 'p.jpg');
  assert.deepEqual(saved.menuImages, ['m1.jpg', 'm2.jpg']);
  assert.equal(saved.ownerName, 'O');
  assert.equal(saved.accountNumber, '123');
});

import { createPlannedOutlets } from '../src/modules/food/restaurant/services/outlets.service.js';

test('planned outlets listed at onboarding become approved outlets once, copying the main restaurant', async (t) => {
  const planned = { ...main, plannedOutlets: [{ restaurantName: 'B' }, { restaurantName: 'C' }], profileImage: 'main.jpg', menuImages: ['m.jpg'] };
  t.mock.method(FoodRestaurant, 'findById', () => chain(planned));
  t.mock.method(FoodRestaurant, 'findOne', () => chain(null));
  const made = [];
  t.mock.method(FoodRestaurant, 'create', async (d) => { made.push(d); return { _id: id(), ...d }; });
  let cleared = false;
  t.mock.method(FoodRestaurant, 'updateOne', async (_q, u) => { if (u.$unset?.plannedOutlets) cleared = true; });
  await createPlannedOutlets(main._id);
  assert.deepEqual(made.map((d) => d.restaurantName), ['B', 'C']);
  assert.ok(made.every((d) => d.status === 'approved' && d.profileImage === 'main.jpg' && String(d.parentRestaurantId) === String(main._id)));
  assert.equal(cleared, true);
});

import { removeOutlet } from '../src/modules/food/restaurant/services/outlets.service.js';

test('owner can remove a pending/rejected outlet, never the main or a running one', async (t) => {
  const pending = { _id: id(), parentRestaurantId: main._id, status: 'pending' };
  const running = { _id: id(), parentRestaurantId: main._id, status: 'approved' };
  const docs = [main, pending, running];
  t.mock.method(FoodRestaurant, 'findById', (i) => chain(docs.find((d) => String(d._id) === String(i)) || null));
  t.mock.method(FoodRestaurant, 'find', () => chain(docs));
  let deleted = null;
  t.mock.method(FoodRestaurant, 'deleteOne', async (q) => { deleted = String(q._id); });
  await removeOutlet(main._id, pending._id);
  assert.equal(deleted, String(pending._id));
  await assert.rejects(() => removeOutlet(main._id, running._id), /pending or rejected/);
  await assert.rejects(() => removeOutlet(main._id, main._id), /main restaurant/);
});

import { resubmitOutlet } from '../src/modules/food/restaurant/services/outlets.service.js';

test('rejected outlet: owner changes only name/pictures/hours and it goes back to pending', async (t) => {
  let saved = false;
  const rejected = { _id: id(), parentRestaurantId: main._id, status: 'rejected', rejectionReason: 'ok', restaurantName: 'jh', save: async () => { saved = true; } };
  const approved = { _id: id(), parentRestaurantId: main._id, status: 'approved', save: async () => {} };
  const docs = [main, rejected, approved];
  t.mock.method(FoodRestaurant, 'findById', (i) => { const d = docs.find((x) => String(x._id) === String(i)) || null; return Object.assign(chain(d), d ? { then: (r) => r(d) } : {}); });
  t.mock.method(FoodRestaurant, 'find', () => chain(docs));
  t.mock.method(FoodRestaurant, 'findOne', () => chain(null));
  await resubmitOutlet(main._id, rejected._id, { restaurantName: ' Jh Two ', profileImage: 'p.jpg' });
  assert.equal(rejected.status, 'pending');
  assert.equal(rejected.restaurantName, 'Jh Two');
  assert.equal(rejected.profileImage, 'p.jpg');
  assert.equal(rejected.rejectionReason, undefined);
  assert.ok(saved);
  await assert.rejects(() => resubmitOutlet(main._id, approved._id, { restaurantName: 'X' }), /already approved/);
});
