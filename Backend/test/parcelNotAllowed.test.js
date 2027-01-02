import test from 'node:test';
import assert from 'node:assert/strict';
import { notAllowedItems } from '../src/modules/taxi/admin/services/adminService.js';

test('parcel not-allowed list: lines or array, blanks dropped, capped', () => {
    assert.deepEqual(notAllowedItems('Cash\n\n  Live animals  \n'), ['Cash', 'Live animals']);
    assert.deepEqual(notAllowedItems(['Drugs', ' ', null]), ['Drugs']);
    assert.deepEqual(notAllowedItems(undefined), []);
    assert.equal(notAllowedItems(Array.from({ length: 30 }, (_, i) => `x${i}`)).length, 20);
    assert.equal(notAllowedItems('y'.repeat(200))[0].length, 120);
});
