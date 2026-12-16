import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanReport, fingerprintOf, CrashReport } from '../src/modules/common/crashReport/crashReport.service.js';

test('rejects unknown app or empty report', () => {
    assert.equal(cleanReport({ app: 'hacker', message: 'x' }), null);
    assert.equal(cleanReport({ app: 'user' }), null);
    assert.equal(cleanReport(null), null);
});

test('clips long input, ignores client identity/ip, fixes bad dates', () => {
    const r = cleanReport({ app: 'USER', message: 'a'.repeat(9000), ip: '1.1.1.1', verified: true, occurredAt: 'nope', fatal: 'true', screen: { $gt: '' } });
    assert.equal(r.app, 'user');
    assert.equal(r.message.length, 2000);
    assert.equal(r.ip, undefined);
    assert.equal(r.verified, undefined);
    assert.equal(r.screen, '');
    assert.equal(r.fatal, true);
    assert.ok(r.occurredAt instanceof Date && !Number.isNaN(r.occurredAt.getTime()));
});

test('same crash on different lines/devices groups together', () => {
    const a = { app: 'driver', errorType: 'StateError', stack: '#0 main (file.dart:10:5)' };
    assert.equal(fingerprintOf(a), fingerprintOf({ ...a, stack: '#0 main (file.dart:12:7)' }));
    assert.notEqual(fingerprintOf(a), fingerprintOf({ ...a, errorType: 'RangeError' }));
});

test('reports expire after 30 days', () => {
    const ttl = CrashReport.schema.indexes().find(([, o]) => o.expireAfterSeconds);
    assert.equal(ttl[1].expireAfterSeconds, 30 * 24 * 60 * 60);
});
