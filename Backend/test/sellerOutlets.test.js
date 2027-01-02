import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Seller } from '../src/modules/quick-commerce/seller/models/seller.model.js';
import { QuickOrder } from '../src/modules/quick-commerce/models/quickOrder.model.js';
import {
  getOutletIds, assertSameGroup, addOutlet, removeOutlet, resubmitOutlet, createPlannedOutlets,
} from '../src/modules/quick-commerce/seller/services/outlets.service.js';
import { outletOrderScope } from '../src/modules/quick-commerce/seller/middleware/outletOrderScope.js';

const runHook = (doc) => new Promise((resolve, reject) => {
  const hook = Seller.schema.s.hooks._pres.get('validate').find((h) => h.fn.name === 'normalizeSeller');
  hook.fn.call(doc, (err) => (err ? reject(err) : resolve()));
});

const id = () => new mongoose.Types.ObjectId();
const chain = (v) => ({ select: () => chain(v), sort: () => chain(v), lean: async () => v, then: (r) => r(v) });
const main = {
  _id: id(), name: 'Owner', shopName: 'Main Mart', phone: '9876543210', approved: true, approvalStatus: 'approved',
  location: { latitude: 22.7, longitude: 75.8, coordinates: [75.8, 22.7], formattedAddress: 'Indore' },
  bankInfo: { accountNumber: '123' }, documents: { panNumber: 'ABCDE1234F' }, shopInfo: { zoneId: id(), openingHours: '9 AM - 9 PM' },
  businessCategoryIds: [id()], fcmTokens: ['tok'],
};
const outletB = { _id: id(), parentSellerId: main._id, shopName: 'Branch B', approvalStatus: 'pending' };
const stranger = { _id: id(), shopName: 'Other' };

function stubDb(t) {
  const docs = [main, outletB, stranger];
  t.mock.method(Seller, 'findById', (i) => chain(docs.find((d) => String(d._id) === String(i)) || null));
  t.mock.method(Seller, 'find', (q) => {
    const or = q.$or || [];
    const ids = or.map((c) => String(c._id || c.parentSellerId));
    const inIds = (q._id?.$in || []).map(String);
    return chain(docs.filter((d) => ids.includes(String(d._id)) || ids.includes(String(d.parentSellerId)) || inIds.includes(String(d._id))));
  });
}

test('outlet keeps no unique phone / email keys, so one owner phone can have many outlets', async () => {
  const d = new Seller({ name: 'O', shopName: 'B', phone: '9876543210', email: 'a@b.com', parentSellerId: id(), shopInfo: { alternatePhone: '9000000001' } });
  await runHook(d);
  assert.equal(d.phoneDigits, undefined);
  assert.equal(d.phoneLast10, undefined);
  assert.equal(d.alternatePhoneLast10, undefined);
  assert.equal(d.email, undefined);
  assert.equal(d.phone, '9876543210');
  const m = new Seller({ name: 'O', shopName: 'M', phone: '9876543210' });
  await runHook(m);
  assert.equal(m.phoneLast10, '9876543210');
});

test('outlet ids = main + its outlets, from any of them; strangers are refused', async (t) => {
  stubDb(t);
  const fromMain = (await getOutletIds(main._id)).sort();
  assert.deepEqual(fromMain, [String(main._id), String(outletB._id)].sort());
  assert.deepEqual((await getOutletIds(outletB._id)).sort(), fromMain);
  await assert.rejects(() => assertSameGroup(main._id, stranger._id), /does not belong/);
});

test('new outlet copies owner/bank/location from main, own name/picture/hours/categories, waits for approval', async (t) => {
  stubDb(t);
  let saved;
  t.mock.method(Seller, 'create', async (d) => { saved = d; return { _id: id(), ...d }; });
  t.mock.method(Seller, 'updateOne', async () => ({}));
  await addOutlet(outletB._id, { shopName: ' Branch C ', openingHours: '8 AM - 8 PM', shopImage: 'u.png' });
  assert.equal(saved.parentSellerId.toString(), String(main._id));
  assert.equal(saved.shopName, 'Branch C');
  assert.equal(saved.bankInfo.accountNumber, '123');
  assert.equal(saved.location.formattedAddress, 'Indore');
  assert.equal(saved.shopInfo.openingHours, '8 AM - 8 PM');
  assert.equal(saved.shopInfo.shopImage, 'u.png');
  assert.equal(String(saved.shopInfo.zoneId), String(main.shopInfo.zoneId));
  assert.equal(saved.approvalStatus, 'pending');
  assert.equal(saved.isAcceptingOrders, false);
  assert.deepEqual(saved.businessCategoryIds, main.businessCategoryIds);
  await assert.rejects(() => addOutlet(main._id, { shopName: '  ' }), /name is required/);
  await assert.rejects(() => addOutlet(main._id, { shopName: 'branch  b' }), /already have an outlet/);
});

test('admin-made outlet is live at once', async (t) => {
  stubDb(t);
  let saved;
  t.mock.method(Seller, 'create', async (d) => { saved = d; return { _id: id(), ...d }; });
  await addOutlet(main._id, { shopName: 'Fresh' }, { byAdmin: true });
  assert.equal(saved.approvalStatus, 'approved');
  assert.equal(saved.isAcceptingOrders, false, 'orders stay off until the seller switches them on');
  assert.equal(new Seller({}).isAcceptingOrders, false);
});

test('planned outlets become approved outlets on first approval', async (t) => {
  stubDb(t);
  const made = [];
  t.mock.method(Seller, 'create', async (d) => { made.push(d); return { _id: id(), ...d }; });
  t.mock.method(Seller, 'updateOne', async () => ({}));
  const planned = { ...main, _id: id(), plannedOutlets: [{ shopName: 'P1' }, { shopName: 'P2' }] };
  const prev = Seller.findById;
  t.mock.method(Seller, 'findById', (i) => (String(i) === String(planned._id) ? chain(planned) : prev.call(Seller, i)));
  const res = await createPlannedOutlets(planned._id);
  assert.equal(res.length, 2);
  assert.ok(made.every((m) => m.approvalStatus === 'approved'));
});

test('only a pending / rejected outlet can be removed; main never', async (t) => {
  stubDb(t);
  t.mock.method(Seller, 'deleteOne', async () => ({}));
  await assert.doesNotReject(() => removeOutlet(main._id, outletB._id));
  await assert.rejects(() => removeOutlet(main._id, main._id), /main store cannot/);
  outletB.approvalStatus = 'approved';
  await assert.rejects(() => removeOutlet(main._id, outletB._id), /pending or rejected/);
  outletB.approvalStatus = 'pending';
});

test('resubmit sends a rejected outlet back to pending with only name/picture/hours changed', async (t) => {
  const doc = { _id: id(), parentSellerId: main._id, approvalStatus: 'rejected', approvalNotes: 'blurry', shopInfo: {}, save: async function () { return this; } };
  t.mock.method(Seller, 'findById', (i) => chain(String(i) === String(doc._id) ? doc : main));
  t.mock.method(Seller, 'find', () => chain([main, { _id: doc._id, shopName: 'Old', parentSellerId: main._id }]));
  const r = await resubmitOutlet(main._id, doc._id, { shopName: 'New name', shopImage: 'n.png' });
  assert.equal(r.status, 'pending');
  assert.equal(doc.approvalNotes, '');
  assert.equal(doc.shopName, 'New name');
  assert.equal(doc.shopInfo.shopImage, 'n.png');
});

test('acting on a sibling outlet order runs as that outlet', async (t) => {
  stubDb(t);
  t.mock.method(QuickOrder, 'findOne', () => chain({ items: [{ sourceId: String(outletB._id) }] }));
  const req = { params: { orderId: 'Q1' }, user: { userId: String(main._id), role: 'SELLER' } };
  await outletOrderScope(req, {}, () => {});
  assert.equal(req.user.userId, String(outletB._id));
  const req2 = { params: { orderId: 'Q1' }, user: { userId: String(stranger._id) } };
  await outletOrderScope(req2, {}, () => {});
  assert.equal(req2.user.userId, String(stranger._id));
});

test('planned outlets keep name, hours, picture and categories; duplicates and blanks dropped', async (t) => {
  let set;
  t.mock.method(Seller, 'updateOne', async (_f, u) => { set = u; return {}; });
  const { savePlannedOutlets } = await import('../src/modules/quick-commerce/seller/services/outlets.service.js');
  const r = await savePlannedOutlets(id(), [{ shopName: ' A ', openingHours: '9 AM - 5 PM', shopImage: 'x.png', businessCategoryIds: ['c1'] }, 'a', '', { shopName: 'B' }]);
  assert.deepEqual(r.plannedOutlets, ['A', 'B']);
  assert.equal(set.$set.plannedOutlets[0].openingHours, '9 AM - 5 PM');
  assert.deepEqual(set.$set.plannedOutlets[0].businessCategoryIds, ['c1']);
});
