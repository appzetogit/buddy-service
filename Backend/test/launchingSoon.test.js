import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { cleanLaunchDate, isBlocked, launchingSoonRequestAllow, launchingSoonStatusFor } from '../src/modules/common/launchingSoon/launchingSoon.service.js';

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

const id = '64b000000000000000000001';
const lean = (v) => ({ lean: async () => v });

test('an allowed customer is let in, others stay held', async (t) => {
    const { LaunchingSoon, LaunchingSoonRequest, FoodUser } = mongoose.models;
    t.mock.method(LaunchingSoon, 'findOne', () => lean({ mode: 'all_users' }));
    t.mock.method(FoodUser, 'exists', async () => ({ _id: id }));
    t.mock.method(FoodUser, 'countDocuments', async () => 300);
    let allowed = null;
    t.mock.method(LaunchingSoonRequest, 'exists', async () => allowed);
    const held = await launchingSoonStatusFor({ userId: id, role: 'USER' });
    assert.deepEqual([held.blocked, held.userNumber], [true, 300]);
    allowed = { _id: id };
    assert.deepEqual(await launchingSoonStatusFor({ userId: id, role: 'USER' }), { blocked: false });
    assert.equal((await launchingSoonStatusFor(undefined)).blocked, true); // a guest is never "allowed"
});

test('Allow notifies once; undo, repeat and a bad body do not', async (t) => {
    const { LaunchingSoonRequest: R } = mongoose.models;
    let row = { _id: id, userId: id, allowedAt: null };
    t.mock.method(R, 'findOneAndUpdate', (q, u) => {
        if ((q.allowedAt === null) !== (row.allowedAt === null)) return lean(null);
        row = { ...row, ...u.$set };
        return lean(row);
    });
    t.mock.method(R, 'findById', () => lean(row));
    const sent = [];
    const errors = [];
    const res = { status: () => res, json: (b) => b };
    const call = (allowed) => launchingSoonRequestAllow({ params: { id }, body: { allowed } }, res, (e) => errors.push(e), async (to) => sent.push(to));
    await call(true);
    await call(true);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0], { ownerType: 'USER', ownerId: id });
    await call(false);
    assert.equal(row.allowedAt, null);
    await call('yes');
    assert.deepEqual([sent.length, errors.length], [1, 1]);
});
