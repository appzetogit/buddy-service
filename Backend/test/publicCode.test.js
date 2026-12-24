import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePublicCode, isPublicCode } from '../src/utils/publicCode.js';

test('public ids accept #, spaces and lower case; the long database id is not a public id', () => {
    assert.equal(normalizePublicCode(' #rest882918 '), 'REST882918');
    assert.ok(isPublicCode('#REST882918', 'REST'));
    assert.ok(isPublicCode('sell305177', 'SELL'));
    assert.ok(!isPublicCode('SELL305177', 'REST'));
    assert.ok(!isPublicCode('REST88291', 'REST')); // 5 digits
    assert.ok(!isPublicCode('6b20e55aa73458bab82917f1', 'REST'));
});
