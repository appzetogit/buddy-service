import assert from 'node:assert/strict';
import { prepTimeFields } from './prepTime.js';

assert.deepEqual(prepTimeFields('15-20 mins'), { prepTime: '15-20 mins', prepTimeMinutes: 20, estimatedDeliveryTime: '30-35 mins', estimatedDeliveryTimeMinutes: 35 });
assert.deepEqual(prepTimeFields('20'), { prepTime: '20', prepTimeMinutes: 20, estimatedDeliveryTime: '35 mins', estimatedDeliveryTimeMinutes: 35 });
assert.equal(prepTimeFields(''), null);
assert.equal(prepTimeFields('half an hour'), null);
assert.equal(prepTimeFields(undefined), null);
console.log('prepTime tests ok');
