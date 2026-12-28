import test from 'node:test';
import assert from 'node:assert/strict';
import { withAdminCache } from '../src/middleware/cache.js';

const mockRes = () => {
  const headers = {};
  const listeners = {};
  return {
    statusCode: 200,
    headers,
    setHeader(k, v) { headers[k] = v; },
    on(ev, fn) { listeners[ev] = fn; },
    emitFinish() { if (listeners.finish) listeners.finish(); },
    json(body) { this.body = body; return this; },
    send(text) { this.sent = text; return this; },
  };
};

test('withAdminCache caches GET responses and invalidates on write', async () => {
  const mw = withAdminCache({ prefix: 'test_admin_cache' });
  let handlerCalls = 0;

  const req1 = { method: 'GET', path: '/zones', originalUrl: '/api/v1/food/admin/zones', query: {}, headers: {} };
  const res1 = mockRes();
  await mw(req1, res1, () => {
    handlerCalls += 1;
    res1.json({ success: true, data: [1, 2] });
  });
  assert.equal(handlerCalls, 1);
  assert.equal(res1.headers['X-Cache'], 'MISS');

  const req2 = { method: 'GET', path: '/zones', originalUrl: '/api/v1/food/admin/zones', query: {}, headers: {} };
  const res2 = mockRes();
  await mw(req2, res2, () => {
    handlerCalls += 1;
  });
  assert.equal(handlerCalls, 1);
  assert.equal(res2.headers['X-Cache'], 'HIT');
  assert.equal(res2.sent, JSON.stringify({ success: true, data: [1, 2] }));

  // Write invalidates cache
  const writeReq = { method: 'POST', path: '/zones', originalUrl: '/api/v1/food/admin/zones', query: {}, headers: {} };
  const writeRes = mockRes();
  await mw(writeReq, writeRes, () => {
    writeRes.emitFinish();
  });

  const req3 = { method: 'GET', path: '/zones', originalUrl: '/api/v1/food/admin/zones', query: {}, headers: {} };
  const res3 = mockRes();
  await mw(req3, res3, () => {
    handlerCalls += 1;
    res3.json({ success: true, data: [1, 2, 3] });
  });
  assert.equal(handlerCalls, 2);
  assert.equal(res3.headers['X-Cache'], 'MISS');
});
