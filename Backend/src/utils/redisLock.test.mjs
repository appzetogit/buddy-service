// node src/utils/redisLock.test.mjs
import assert from 'assert';
import { withLock } from './redisLock.js';

const kv = new Map();
const fake = { isOpen: true, set: async (k, v, o) => (o.NX && kv.has(k) ? null : (kv.set(k, v), 'OK')), get: async (k) => kv.get(k) ?? null, del: async (k) => kv.delete(k) };
let runs = 0;
const job = async () => { runs++; await new Promise((r) => setTimeout(r, 20)); return 'done'; };
const [a, b] = await Promise.all([withLock('x', 1000, job, () => fake), withLock('x', 1000, job, () => fake)]);
assert.deepStrictEqual([runs, [a, b].filter(Boolean).length], [1, 1]); // only one of two overlapping runs works
assert.strictEqual(await withLock('x', 1000, job, () => fake), 'done'); // lock released afterwards
assert.strictEqual(await withLock('y', 1000, job, () => null), 'done'); // no Redis -> still runs
console.log('redisLock ok');
process.exit(0);
