import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as flow from '../src/modules/quick-commerce/services/quickRiderFlow.service.js';

// The withAttemptLimit import once sat inside the file's header comment, so every drop OTP
// check and delivery completion died with "withAttemptLimit is not defined".
test('quick rider flow imports withAttemptLimit outside any comment', () => {
    const src = readFileSync(new URL('../src/modules/quick-commerce/services/quickRiderFlow.service.js', import.meta.url), 'utf8');
    assert.match(src.replace(/\/\*[\s\S]*?\*\//g, ''), /import \{ withAttemptLimit \}/);
    assert.equal(typeof flow.verifyDropOtp, 'function');
    assert.equal(typeof flow.completeDelivery, 'function');
});
