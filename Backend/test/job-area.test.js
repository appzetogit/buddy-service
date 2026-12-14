import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { isRiderInArea, riderPoint } from '../src/modules/common/jobArea.js';

const square = [[0, 0], [0, 10], [10, 10], [10, 0]].map(([latitude, longitude]) => ({ latitude, longitude }));
const area = { zoneIds: ['z1'], polygons: [square], pickup: { lat: 5, lng: 5 } };

test('a rider with a location counts only when it is inside the zone', () => {
    assert.ok(isRiderInArea({ lastLat: 5, lastLng: 5 }, area));
    assert.ok(isRiderInArea({ currentLocation: { coordinates: [2, 3] } }, area));
    assert.ok(!isRiderInArea({ lastLat: 50, lastLng: 50, zone: 'z1' }, area));
});

test('without a location the saved zone decides', () => {
    assert.ok(isRiderInArea({ zone: 'z1' }, area));
    assert.ok(isRiderInArea({ zoneId: 'z1' }, area));
    assert.ok(!isRiderInArea({ zone: 'z2' }, area));
    assert.ok(!isRiderInArea({}, area));
    assert.equal(riderPoint({ location: { coordinates: [0, 0] } }), null);
});

test('a pickup in no zone allows only riders near it', () => {
    const none = { zoneIds: [], polygons: [], pickup: { lat: 22.72, lng: 75.86 } };
    assert.ok(isRiderInArea({ lastLat: 22.73, lastLng: 75.87 }, none));
    assert.ok(!isRiderInArea({ lastLat: 29.22, lastLng: 78.97 }, none));
    mongoose.disconnect();
});
