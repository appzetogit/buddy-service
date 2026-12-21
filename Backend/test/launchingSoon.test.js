import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLaunchDate, isBlocked } from '../src/modules/common/launchingSoon/launchingSoon.service.js';

const T0 = new Date('2026-12-15T10:00:00Z');
const before = new Date('2026-12-01T00:00:00Z');
const after = new Date('2026-12-16T00:00:00Z');

test('off: nobody is gated', () => {
    assert.equal(isBlocked({ mode: 'off', enabledAt: T0 }, 'user', after), false);
    assert.equal(isBlocked({ mode: 'off' }, undefined, null), false);
});

test('new_users: only customers who signed up after the cut-off', () => {
    const s = { mode: 'new_users', enabledAt: T0 };
    assert.equal(isBlocked(s, 'USER', after), true);
    assert.equal(isBlocked(s, 'user', T0), true); // the cut-off itself counts as new
    assert.equal(isBlocked(s, 'user', before), false); // existing customer keeps using the app
    assert.equal(isBlocked(s, undefined, null), false); // a guest can still browse and register
    assert.equal(isBlocked(s, 'user', null), false); // unknown account: fail open
});

test('all_users: every customer and guest, but never partners or staff', () => {
    const s = { mode: 'all_users', enabledAt: null };
    assert.equal(isBlocked(s, 'user', before), true);
    assert.equal(isBlocked(s, undefined, null), true);
    for (const role of ['DRIVER', 'RESTAURANT', 'SELLER', 'ADMIN', 'DELIVERY_PARTNER']) assert.equal(isBlocked(s, role, before), false);
});

test('partners are not gated in new_users mode either', () => {
    assert.equal(isBlocked({ mode: 'new_users', enabledAt: T0 }, 'RESTAURANT', after), false);
});

test('launch date: a real day or empty', () => {
    assert.equal(cleanLaunchDate(' 2027-01-01 '), '2027-01-01');
    assert.equal(cleanLaunchDate(''), '');
    assert.equal(cleanLaunchDate(null), '');
    for (const bad of ['2027-02-30', '1 January', '2027-1-1']) assert.throws(() => cleanLaunchDate(bad));
});
