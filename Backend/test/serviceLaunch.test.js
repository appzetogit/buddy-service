import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { refuseIfComingSoon, saveServiceLaunch, serviceLaunchPublic } from '../src/modules/common/serviceLaunch/serviceLaunch.service.js';

test('one service on hold: the app is told, and only its new orders are refused', async (t) => {
    const { ServiceLaunch } = mongoose.models;
    const rows = new Map();
    t.mock.method(ServiceLaunch, 'findOneAndUpdate', async ({ service }, update) => { rows.set(service, { service, ...update.$set }); });
    t.mock.method(ServiceLaunch, 'find', () => ({ lean: async () => [...rows.values()] }));
    await saveServiceLaunch('taxi', { comingSoon: true, title: '', message: 'Soon in your city', launchDate: '2027-02-01' });

    const call = async (fn, body = {}) => {
        let out = 'next';
        const res = { set() {}, status: (code) => ({ json: (j) => { out = { code, ...j }; } }) };
        await fn({ body }, res, () => {});
        return out;
    };
    const { services } = (await call(serviceLaunchPublic)).data;
    assert.deepEqual(services.taxi, { comingSoon: true, title: 'Taxi is coming soon', message: 'Soon in your city', launchDate: '2027-02-01' });
    assert.deepEqual(services.food, { comingSoon: false });

    const refused = await call(refuseIfComingSoon('taxi'));
    assert.deepEqual([refused.success, refused.code], [false, 'SERVICE_COMING_SOON']);
    assert.equal(await call(refuseIfComingSoon('food')), 'next');
    assert.equal(await call(refuseIfComingSoon((req) => req.body.kind), { kind: 'parcel' }), 'next');

    await saveServiceLaunch('taxi', { comingSoon: false });
    assert.equal(await call(refuseIfComingSoon('taxi')), 'next');
    await assert.rejects(saveServiceLaunch('constructor', {}), /Unknown service/);
    await assert.rejects(saveServiceLaunch('food', { launchDate: '2027-02-30' }));

    t.mock.method(ServiceLaunch, 'find', () => { throw new Error('db down'); });
    t.mock.method(Date, 'now', () => 8e15); // past the cache
    assert.equal(await call(refuseIfComingSoon('taxi')), 'next');
});
