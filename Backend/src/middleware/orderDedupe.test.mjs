// node src/middleware/orderDedupe.test.mjs
import assert from 'assert';
import { orderDedupe } from './orderDedupe.js';

const store = new Set();
const fake = { isOpen: true, set: async (k, v, o) => (o.NX && store.has(k) ? null : (store.add(k), 'OK')), del: async (k) => store.delete(k) };
const run = async (body, status = 201) => {
    let code = null, finish;
    const res = { statusCode: status, status(c) { code = c; return this; }, json() { return this; }, on(e, f) { finish = f; } };
    let passed = false;
    await orderDedupe(5, () => fake)({ user: { userId: 'u1' }, originalUrl: '/o', body, headers: {} }, res, () => { passed = true; });
    return { passed, code, finish };
};
const a = await run({ items: [1] });
assert.ok(a.passed);
assert.strictEqual((await run({ items: [1] })).code, 409);          // same order again -> refused
assert.ok((await run({ items: [2] })).passed);                       // different order -> fine
const failed = await run({ items: [3] }, 400); failed.finish();      // first try failed -> key released
assert.ok((await run({ items: [3] })).passed);
console.log('orderDedupe ok');
process.exit(0);
