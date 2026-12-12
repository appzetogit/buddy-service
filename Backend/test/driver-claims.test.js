/**
 * A registration-time driver token must resolve to the delivery partner once one exists.
 * Run: node test/driver-claims.test.js
 */
import assert from 'node:assert/strict';
import { healDriverClaims } from '../src/core/auth/driverClaims.js';

const stale = { role: 'DRIVER', identityId: 'I', userId: 'I', sub: 'I' };
const found = (onboardingComplete, partner) => ({
  findIdentity: async () => ({ onboardingComplete }),
  findPartner: async () => partner,
});
const never = { findIdentity: assert.fail, findPartner: assert.fail };

assert.deepEqual(await healDriverClaims(stale, found(true, { _id: 'P' })), { ...stale, userId: 'P', sub: 'P' });
assert.equal(await healDriverClaims(stale, found(false, { _id: 'P' })), stale, 'still registering');
assert.equal(await healDriverClaims(stale, found(true, null)), stale, 'no partner profile');
const good = { ...stale, userId: 'P', sub: 'P' };
assert.equal(await healDriverClaims(good, never), good, 'normal login: no database read');
const customer = { role: 'USER', identityId: 'I', userId: 'I' };
assert.equal(await healDriverClaims(customer, never), customer);
console.log('driver-claims: ok');
