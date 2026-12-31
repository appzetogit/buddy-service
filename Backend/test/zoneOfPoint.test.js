import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: 'mongodb://127.0.0.1:1/x', REDIS_ENABLED: 'false', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' });
const { zoneOfPoint } = await import('../src/modules/taxi/services/matchingService.js');
const box = (name, lng, lat, r) => ({ name, geometry: { coordinates: [[[lng - r, lat - r], [lng + r, lat - r], [lng + r, lat + r], [lng - r, lat + r], [lng - r, lat - r]]] } });

test('a trip belongs to the smallest zone around its pickup', () => {
  const zones = [box('State', 79, 29, 2), box('Kashipur', 79, 29, 0.2), box('Indore', 75.8, 22.7, 0.3)];
  const of = (point) => zoneOfPoint(zones, point)?.name;
  assert.deepEqual([of([79, 29]), of([80, 29]), of([75.8, 22.7]), of([77, 28.6 - 10]), of(undefined)], ['Kashipur', 'State', 'Indore', undefined, undefined]);
});
test.after(() => setTimeout(() => process.exit(), 100).unref());
