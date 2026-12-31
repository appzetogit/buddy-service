/** Commission of single dishes and add-ons, on real orders. DB part: TEST_MONGODB_URI=mongodb://.../x_test */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

let mongoose; let tx; let service; let orders; let helpers; let finance;
const M = {};
before(async () => {
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri || 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  tx = await import('../src/modules/food/orders/services/foodTransaction.service.js');
  if (skip) return;
  service = await import('../src/modules/food/admin/services/itemCommission.service.js');
  orders = await import('../src/modules/food/orders/services/order.service.js');
  helpers = await import('../src/modules/food/orders/services/order.helpers.js');
  finance = await import('../src/modules/food/restaurant/services/restaurantFinance.service.js');
  ({ FoodRestaurantCommission: M.Rule } = await import('../src/modules/food/admin/models/restaurantCommission.model.js'));
  ({ FoodRestaurant: M.Restaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js'));
  ({ FoodItem: M.Item } = await import('../src/modules/food/admin/models/food.model.js'));
  ({ FoodAddon: M.Addon } = await import('../src/modules/food/restaurant/models/foodAddon.model.js'));
  ({ FoodOrder: M.Order } = await import('../src/modules/food/orders/models/order.model.js'));
  ({ FoodTransaction: M.Tx } = await import('../src/modules/food/orders/models/foodTransaction.model.js'));
  await mongoose.connect(uri);
  await mongoose.connection.db.dropDatabase();
});
after(async () => {
  if (!skip) {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
  setTimeout(() => process.exit(), 200).unref();
});

const rule = (type, value, itemCommissions = []) => ({ defaultCommission: { type, value }, itemCommissions });
const item = (itemId, price, quantity = 1, more = {}) => ({ itemId, name: itemId, price, quantity, ...more });

test('without item rates the commission is exactly the old one', () => {
  for (const [base, r] of [[333.33, rule('percentage', 12.5)], [40, rule('amount', 50)], [0, rule('percentage', 10)], [100, null]]) {
    const { lines, ...result } = tx.computeOrderCommission(base, [item('a', base)], r);
    assert.deepEqual(result, tx.computeRestaurantCommissionAmount(base, r));
    assert.deepEqual(lines, []);
  }
});

test('own rates apply to their items, the default to the rest', () => {
  const items = [item('burger', 200, 2), item('dip', 30, 3), item('roti', 10, 10)];
  const own = [{ itemId: 'burger', type: 'percentage', value: 20 }, { itemId: 'dip', type: 'amount', value: 5 }];
  const { commissionAmount, lines } = tx.computeOrderCommission(590, items, rule('percentage', 10, own));
  assert.deepEqual(lines.map((l) => [l.name, l.amount, l.commission]), [['burger', 400, 80], ['dip', 90, 15], ['Other items', 100, 10]]);
  assert.equal(commissionAmount, 105);
});

test('0% item, fixed amount above the price, and a fixed restaurant commission', () => {
  const total = (base, items, r) => tx.computeOrderCommission(base, items, r).commissionAmount;
  assert.equal(total(300, [item('a', 200), item('b', 100)], rule('percentage', 10, [{ itemId: 'a', type: 'percentage', value: 0 }])), 10);
  assert.equal(total(20, [item('a', 10, 2)], rule('percentage', 10, [{ itemId: 'a', type: 'amount', value: 50 }])), 20);
  // The restaurant's fixed amount is once per order, and only when something is left for it.
  assert.equal(total(300, [item('a', 200), item('b', 100)], rule('amount', 15, [{ itemId: 'a', type: 'percentage', value: 10 }])), 35);
  assert.equal(total(200, [item('a', 200)], rule('amount', 15, [{ itemId: 'a', type: 'percentage', value: 10 }])), 20);
});

test('saved rates reach the order, payout, transaction and statement; the customer never sees them', { skip }, async () => {
  const SHOP = [79, 29];
  const restaurant = async (name) => (await M.Restaurant.collection.insertOne({
    restaurantName: name, status: 'approved', isAcceptingOrders: true, location: { type: 'Point', coordinates: SHOP, latitude: SHOP[1], longitude: SHOP[0] },
  })).insertedId;
  const dish = async (restaurantId, name, price) => (await M.Item.collection.insertOne({ name, price, restaurantId, approvalStatus: 'approved', isAvailable: true })).insertedId;
  const r1 = await restaurant('One');
  const r2 = await restaurant('Two');
  const [burger, roti, tea] = [await dish(r1, 'Burger', 200), await dish(r1, 'Roti', 10), await dish(r2, 'Tea', 50)];
  const dip = (await M.Addon.collection.insertOne({ restaurantId: r1, approvalStatus: 'approved', isAvailable: true, isDeleted: false, draft: { name: 'Dip', price: 30 }, published: { name: 'Dip', price: 30 } })).insertedId;
  await M.Rule.create({ restaurantId: r1, defaultCommission: { type: 'percentage', value: 10 } });

  const userId = new mongoose.Types.ObjectId();
  const { FoodUserWallet } = await import('../src/modules/food/user/models/userWallet.model.js');
  await FoodUserWallet.create({ userId, balance: 10000 });
  const place = async () => {
    await new Promise((done) => { setTimeout(done, 5100); }); // the rules are cached for 5 seconds
    const line = (id, name, price, quantity) => ({ itemId: String(id), name, price, quantity, restaurantId: String(r1), isVeg: true });
    const result = await orders.createOrder(String(userId), {
      items: [line(burger, 'Burger', 200, 1), line(dip, 'Dip', 30, 2), line(roti, 'Roti', 10, 4)],
      restaurantId: String(r1), paymentMethod: 'wallet', pricing: {},
      address: { street: 'S', city: 'C', state: 'U', zipCode: '1', name: 'N', phone: '9999999999', location: { type: 'Point', coordinates: SHOP } },
    });
    return { result, order: await M.Order.findOne({}).sort({ createdAt: -1 }).lean() };
  };

  const before1 = await place();
  assert.deepEqual([before1.order.pricing.restaurantCommission, before1.order.restaurantSettlement[0].restaurantPayout], [30, 270]);
  assert.equal('commissionLines' in before1.order.restaurantSettlement[0], false);

  // In bulk, over two restaurants; the second has no commission row yet.
  assert.deepEqual(await service.setItemCommissions({ itemIds: [burger, tea], commission: { type: 'percentage', value: 20 } }), { updated: 2 });
  await service.setItemCommissions({ itemIds: [String(dip)], commission: { type: 'amount', value: 5 } });
  const list = await service.getRestaurantItemCommissions(String(r1));
  assert.deepEqual(list.items.map((i) => [i.name, i.kind, i.commission.value, i.commission.own]),
    [['Burger', 'food', 20, true], ['Roti', 'food', 10, false], ['Dip', 'addon', 5, true]]);
  assert.deepEqual((await service.getRestaurantItemCommissions(String(r2))).defaultCommission, { type: 'percentage', value: 0 });

  const { result, order } = await place();
  const row = order.restaurantSettlement[0];
  assert.deepEqual([row.commission, row.restaurantPayout, order.pricing.restaurantCommission], [54, 246, 54]); // 40 + 10 + 4
  assert.equal(order.pricing.total, before1.order.pricing.total); // the customer pays the same
  assert.equal(order.settlementBreakdown.platform.netProfit - before1.order.settlementBreakdown.platform.netProfit, 24);
  const saved = await M.Tx.findOne({ orderId: order._id }).lean();
  assert.deepEqual([saved.amounts.restaurantCommission, saved.amounts.restaurantShare], [54, 246]);

  const forRestaurant = helpers.toRestaurantOrderResponse(helpers.buildRestaurantScopedOrder(order, String(r1)));
  assert.deepEqual(forRestaurant.restaurantEarnings.commissionLines.map((l) => l.commission), [40, 10, 4]);
  assert.equal(forRestaurant.restaurantPayout, 246);
  for (const shown of [result, helpers.stripInternalMoney(helpers.normalizeOrderForClient(order)), helpers.sanitizeOrderForExternal(order)]) {
    assert.equal(JSON.stringify(shown).includes('commissionLines'), false);
  }

  const forAdmin = await orders.getOrderById(String(order._id), { admin: true });
  assert.equal(forAdmin.restaurantSettlement[0].commissionLines.length, 3);
  const { buildRestaurantInvoicePdf, earningRows } = await import('../src/modules/quick-commerce/services/quickInvoice.service.js');
  assert.ok((await buildRestaurantInvoicePdf(order._id, r1)).pdf);
  const e = forRestaurant.restaurantEarnings;
  const rows = earningRows({ goods: e.foodAmount, packaging: 0, commission: e.commission, commissionLines: e.commissionLines, discount: 0, payout: e.payout });
  assert.deepEqual(rows.map((r) => r[1]), [300, -40, -10, -4, 246]);

  await M.Order.updateMany({}, { $set: { orderStatus: 'delivered' } });
  assert.match(JSON.stringify(await finance.getRestaurantStatement(String(r1))), /84/); // 30 + 54

  // Changing a rate replaces it; removing it brings the default back; switched off = no commission at all.
  await service.setItemCommissions({ itemIds: [burger], commission: { type: 'percentage', value: 15 } });
  assert.equal((await M.Rule.findOne({ restaurantId: r1 }).lean()).itemCommissions.length, 2);
  await service.setItemCommissions({ itemIds: [burger, dip], commission: null });
  assert.equal((await place()).order.pricing.restaurantCommission, 30);
  await M.Rule.updateOne({ restaurantId: r1 }, { $set: { status: false } });
  await service.setItemCommissions({ itemIds: [burger], commission: { type: 'percentage', value: 15 } });
  assert.equal((await place()).order.pricing.restaurantCommission, 0);

  for (const bad of [{ itemIds: [], commission: null }, { itemIds: [burger], commission: { type: 'percentage', value: 101 } },
    { itemIds: [burger], commission: { type: 'percentage', value: '' } }, { itemIds: [burger] }, { itemIds: [burger], commission: { type: 'x', value: 1 } }]) {
    await assert.rejects(service.setItemCommissions(bad));
  }
});
