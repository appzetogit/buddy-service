import test from 'node:test';
import assert from 'node:assert/strict';
import { docStatus, documentUpdate, missingRequired, summarize } from '../src/core/verification/verification.js';

const keys = (role, doc) => missingRequired(role, doc).map((i) => i.key);

test('only the legally required documents hold a partner', () => {
    assert.deepEqual(keys('restaurant', {}), ['fssai']);
    assert.deepEqual(keys('restaurant', { fssaiNumber: '12345678901234', fssaiImage: 'https://x/a.jpg' }), []);
    assert.deepEqual(keys('driver', {}), ['aadhaar', 'drivingLicense', 'rc']);
    assert.deepEqual(keys('seller', { businessCategoryNames: ['Electronics'] }), ['shopLicense']);
    assert.deepEqual(keys('seller', { businessCategoryNames: ['Grocery & Kirana'] }), ['shopLicense', 'fssai']);
});

test('summary reports the pending list and the hold flag', () => {
    const s = summarize('restaurant', { docsHold: true });
    assert.equal(s.docsHold, true);
    assert.deepEqual(s.pending, ['FSSAI licence']);
    assert.equal(s.percent, 0);
});

test('admin lists sort partners into complete, pending and on hold', () => {
    const full = { fssaiNumber: '12345678901234', fssaiImage: 'https://x/a.jpg' };
    assert.equal(docStatus('restaurant', full).status, 'complete');
    assert.deepEqual(docStatus('restaurant', {}), { status: 'pending', missing: ['FSSAI licence'] });
    assert.equal(docStatus('restaurant', { ...full, docsHold: true }).status, 'hold');
});

test('uploads are validated before they are saved', () => {
    assert.deepEqual(
        documentUpdate('seller', {}, 'shopLicense', { number: 'ab/123', url: '/uploads/s.jpg' }),
        { 'documents.shopLicenseNumber': 'AB/123', 'documents.shopLicenseImage': '/uploads/s.jpg' },
    );
    assert.deepEqual(documentUpdate('driver', {}, 'rc', { url: 'https://x/rc.jpg' }), { rcUrl: 'https://x/rc.jpg' });
    assert.throws(() => documentUpdate('restaurant', {}, 'fssai', { number: '12', url: 'https://x/a.jpg' }), /valid number/);
    assert.throws(() => documentUpdate('restaurant', {}, 'fssai', { number: '12345678901234' }), /photo is required/);
    assert.throws(() => documentUpdate('restaurant', {}, 'fssai', { number: '12345678901234', url: 'javascript:alert(1)' }), /invalid file URL/);
    assert.throws(() => documentUpdate('restaurant', {}, 'status', {}), /Unknown document/);
});

test('an incomplete restaurant is held, and only full approve lifts it', async (t) => {
    const { FoodRestaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js');
    const { holdIfIncomplete, saveDocument } = await import('../src/core/verification/verification.service.js');
    const writes = [];
    const doc = { _id: 'a'.repeat(24), status: 'approved', docsHold: true };
    t.mock.method(FoodRestaurant, 'findById', () => ({ lean: async () => doc }));
    t.mock.method(FoodRestaurant, 'updateOne', async (_f, u) => writes.push(u.$set));

    assert.equal(await holdIfIncomplete('restaurant', doc._id), true);
    await saveDocument('restaurant', doc._id, 'fssai', { number: '12345678901234', url: '/uploads/f.jpg' });
    assert.equal(writes.some((s) => s.docsHold === false), false);

    Object.assign(doc, { docsHold: false, fssaiNumber: '12345678901234', fssaiImage: '/uploads/f.jpg' });
    await assert.rejects(saveDocument('restaurant', doc._id, 'fssai', { url: '/uploads/g.jpg' }), /already uploaded/);
});

test('admin can hold only an approved partner', async (t) => {
    const { FoodRestaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js');
    const { hold } = await import('../src/core/verification/verification.service.js');
    const writes = [];
    const doc = { _id: 'b'.repeat(24), status: 'pending' };
    t.mock.method(FoodRestaurant, 'findById', () => ({ lean: async () => doc }));
    t.mock.method(FoodRestaurant, 'updateOne', async (_f, u) => writes.push(u.$set));

    await assert.rejects(hold('restaurant', doc._id), /Only an approved/);
    assert.equal(writes.length, 0);
});
