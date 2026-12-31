/** A driver's city, its zones, and who sees the request. DB part: TEST_MONGODB_URI=mongodb://.../x_test */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';

const uri = process.env.TEST_MONGODB_URI || '';
const skip = uri ? false : 'TEST_MONGODB_URI is not set';
if (uri && !/_test\b/.test(uri)) throw new Error('TEST_MONGODB_URI must name a *_test database (it is dropped)');

let mongoose; let cities; let admin; let onboarding; let scope; let adminService;
let Identity; let Partner; let FoodZone; let QuickZone; let TaxiZone;
const box = (lat, lng, r) => [[-r, -r], [-r, r], [r, r], [r, -r]].map(([a, b]) => ({ latitude: lat + a, longitude: lng + b }));
const zone = (id, name, ...area) => ({ id, name, area: box(...area) });
// Like the live set-up: Taxi has one big "Uttarakhand" zone and an Indore zone that reaches Khandwa.
const ZONES = {
  food: [zone('f1', 'indore', 22, 75, 0.2), zone('f2', 'kashipur', 29, 79, 0.2), zone('f3', 'Khandwa', 21.8, 76.3, 0.1)],
  quick: [zone('q1', 'Indore', 22, 75, 0.2), zone('q2', 'Kashipur', 29, 79, 0.2)],
  taxi: [zone('t1', 'Indore', 22, 75, 1.5), zone('t2', 'Uttarakhand', 30, 79, 1.5)],
};

before(async () => {
  process.chdir(os.tmpdir()); // no .env here
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri || 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
  mongoose = (await import('mongoose')).default;
  mongoose.set('autoIndex', false);
  cities = await import('../src/core/identity/driverCities.service.js');
  admin = await import('../src/core/identity/driverOnboardingAdmin.service.js');
  onboarding = await import('../src/core/identity/driverOnboarding.service.js');
  scope = await import('../src/core/admin/zoneScope.js');
  adminService = await import('../src/modules/food/admin/services/admin.service.js');
  ({ BuddyIdentity: Identity } = await import('../src/core/identity/buddyIdentity.model.js'));
  ({ FoodDeliveryPartner: Partner } = await import('../src/modules/food/delivery/models/deliveryPartner.model.js'));
  ({ FoodZone } = await import('../src/modules/food/admin/models/zone.model.js'));
  ({ QuickZone } = await import('../src/modules/quick-commerce/models/quick_zone.model.js'));
  ({ Zone: TaxiZone } = await import('../src/modules/taxi/driver/models/Zone.js'));
  if (skip) return;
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

test('one city gives the right zone of each service', () => {
  const list = cities.buildCities(ZONES);
  const zonesOf = (id) => list.find((c) => c.id === id)?.zones;
  assert.deepEqual(list.map((c) => c.label), ['Indore', 'Kashipur', 'Khandwa', 'Uttarakhand (Taxi only)']);
  assert.deepEqual(zonesOf('kashipur'), { food: 'f2', quick: 'q2', taxi: 't2' });
  assert.deepEqual(zonesOf('khandwa'), { food: 'f3', quick: undefined, taxi: 't1' });
  assert.deepEqual(zonesOf('uttarakhand'), { taxi: 't2' });
});

test('typed cities are matched, and a city we do not serve is refused', () => {
  const list = cities.buildCities(ZONES);
  const typed = (text, services = []) => cities.requireCity(list, { text, services }).id;
  assert.equal(typed(' KASHIPUR, Uttarakhand'), 'kashipur');
  assert.equal(typed('Ramnagar Uttarakhand', ['taxi']), 'uttarakhand');
  assert.throws(() => typed('Delhi'), /not available in your city yet\. We work in: Indore, Kashipur/);
  assert.throws(() => typed('indoor'), /not available in your city/);
  assert.throws(() => typed('Khandwa', ['quickCommerce']), /Marketplace is not available in Khandwa/);
  assert.equal(typed('Khandwa', ['quickCommerce', 'food']), 'khandwa');
  assert.throws(() => cities.requireCity(list, { cityId: '' }), /not available/);
});

test('request list, view and approval follow the employee zones', { skip }, async () => {
  const saved = { food: {}, quick: {}, taxi: {} };
  for (const z of ZONES.food) saved.food[z.name.toLowerCase()] = (await FoodZone.create({ name: z.name, coordinates: z.area }))._id;
  for (const z of ZONES.quick) saved.quick[z.name.toLowerCase()] = (await QuickZone.create({ name: z.name, coordinates: z.area }))._id;
  for (const z of ZONES.taxi) {
    const ring = [...z.area, z.area[0]].map((p) => [p.longitude, p.latitude]);
    saved.taxi[z.name.toLowerCase()] = (await TaxiZone.create({ name: z.name, geometry: { type: 'Polygon', coordinates: [ring] } }))._id;
  }
  let n = 0;
  const driver = async (name) => Identity.create({ phone: `90000000${10 + n++}`, name, roles: ['DRIVER'], onboardingServices: ['food'] });
  const apply = async (doc, requestedAt) => {
    await Identity.updateOne({ _id: doc._id }, { $set: { onboardingComplete: true, 'serviceStatuses.food': { status: 'pending', requestedAt } } });
    return Partner.create({ identityId: doc._id, name: doc.name, phone: doc.phone, status: 'pending', ...cities.partnerZoneFields(doc) });
  };

  const kash = await driver('Kash');
  await assert.rejects(onboarding.updateBasics(kash, { name: 'Kash', city: 'Delhi' }), /not available in your city/);
  await assert.rejects(onboarding.updateBasics(kash, { name: 'Kash', cityId: 'delhi' }), /not available in your city/);
  await onboarding.updateBasics(kash, { name: 'Kash', cityId: 'kashipur' });
  assert.equal(kash.city, 'Kashipur');
  const kashPartner = await apply(kash, new Date('2026-12-30T18:29:00Z')); // 30 Dec 23:59 in India
  assert.deepEqual([kashPartner.zone, kashPartner.quickZoneId, kashPartner.taxiZoneId].map(String),
    [saved.food.kashipur, saved.quick.kashipur, saved.taxi.uttarakhand].map(String));

  const ind = await driver('Ind');
  await onboarding.updateBasics(ind, { name: 'Ind', city: 'indore' }); // older app: typed
  const indPartner = await apply(ind, new Date('2026-12-30T18:31:00Z')); // 31 Dec 00:01 in India
  const none = await driver('None');
  await onboarding.updateBasics(none, { name: 'None' }); // older app, city left empty
  const nonePartner = await apply(none, new Date('2026-12-29T10:00:00Z'));
  const lost = await driver('Lost'); // applied, but the partner profile was deleted
  await Identity.updateOne({ _id: lost._id }, { $set: { onboardingComplete: true, 'serviceStatuses.food': { status: 'pending', requestedAt: new Date('2026-12-28T10:00:00Z') } } });

  const list = async (query = {}) => (await adminService.getDeliveryJoinRequests({ service: 'all', ...query })).requests;
  const names = async (query) => (await list(query)).map((r) => r.name);
  assert.deepEqual((await list()).map((r) => [r.sl, r.name, r.zone]), [[1, 'Ind', 'Indore'], [2, 'Kash', 'Kashipur'], [3, 'None', ''], [4, 'Lost', '']]);
  assert.deepEqual(await names({ fromDate: '2026-12-31', toDate: '2026-12-31' }), ['Ind']);
  assert.deepEqual(await names({ fromDate: '2026-12-30', toDate: '2026-12-30' }), ['Kash']);
  assert.deepEqual(await names({ zone: 'Uttarakhand' }), ['Kash']);
  assert.deepEqual(await names({ zone: 'not_set' }), ['None', 'Lost']);
  await assert.rejects(list({ fromDate: 'abc' }), /From date must be/);

  const employee = (fn) => scope.runWithScope({ zones: { food: [saved.food.kashipur], quick: [saved.quick.kashipur], taxi: null } }, fn);
  await employee(async () => {
    const rows = await list();
    assert.deepEqual(rows.map((r) => r.name), ['Kash', 'None', 'Lost']);
    for (const row of rows) assert.equal((await adminService.getDeliveryPartnerById(String(row._id)))?.name, row.name);
    assert.equal(await adminService.getDeliveryPartnerById(String(indPartner._id)), null);
    assert.equal(await adminService.getDeliveryPartnerById(String(ind._id)), null);
    await assert.rejects(admin.approveDriverService(String(ind._id), 'food'), /not found/);
    assert.deepEqual((await cities.listAdminCities()).map((c) => c.id), ['kashipur']);
    await assert.rejects(admin.setDriverCity(String(nonePartner._id), 'indore'), /not available/);
    await admin.setDriverCity(String(nonePartner._id), 'kashipur');
  });
  assert.equal(String((await Partner.findById(nonePartner._id)).zone), String(saved.food.kashipur));
  const detail = await adminService.getDeliveryPartnerById(String(nonePartner._id));
  assert.deepEqual([detail.zoneName, detail.zoneNames.taxi, detail.cityId], ['Kashipur', 'Uttarakhand', 'kashipur']);
});
