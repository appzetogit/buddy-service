import test from 'node:test';
import assert from 'node:assert/strict';
import { respondBulk, bulkJobStatus } from '../src/modules/common/bulkJob/bulkJob.js';

const fakeRes = () => {
    const r = { code: null, body: null };
    r.status = (c) => { r.code = c; return r; };
    r.json = (b) => { r.body = b; return r; };
    return r;
};

test('without async=true the finished result comes back in one response (older apps)', async () => {
    const res = fakeRes();
    await respondBulk({ body: {} }, res, { message: 'ok', total: 2, run: async () => ({ created: [1, 2] }) });
    assert.equal(res.code, 200);
    assert.deepEqual(res.body.data, { created: [1, 2] });
});

test('a failed sync import still throws to the caller (error handler)', async () => {
    await assert.rejects(respondBulk({ body: {} }, fakeRes(), { message: 'x', total: 1, run: async () => { throw new Error('boom'); } }), /boom/);
});

test('status of a malformed job id is 404, not a crash', async () => {
    const res = fakeRes();
    await bulkJobStatus({ params: { jobId: 'nope' }, user: { userId: 'a' } }, res, (e) => { throw e; });
    assert.equal(res.code, 404);
});
