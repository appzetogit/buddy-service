import { test } from 'node:test';
import assert from 'node:assert';
import { assertNotLocked, recordFailure, clearFailures } from '../src/utils/attemptLimiter.js';

test('locks after max wrong codes and unlocks on clear', () => {
    const key = 'order1:driver1';
    for (let i = 0; i < 6; i++) { assertNotLocked(key); recordFailure(key); }
    assert.throws(() => assertNotLocked(key), { statusCode: 429 });
    assert.doesNotThrow(() => assertNotLocked('order1:other'));
    clearFailures(key);
    assert.doesNotThrow(() => assertNotLocked(key));
});
