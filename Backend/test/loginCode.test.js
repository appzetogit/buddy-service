import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLoginCode, assertEmailLooksRight } from '../src/core/admin/loginCode.util.js';

test('fixed code: unset / clear / set / refuse', () => {
  assert.equal(normalizeLoginCode(undefined), undefined);
  assert.equal(normalizeLoginCode(''), '');
  assert.equal(normalizeLoginCode(null), '');
  assert.equal(normalizeLoginCode(' 4821 '), '4821');
  for (const bad of ['123', '12345', 'abcd', '1111', '0000']) assert.throws(() => normalizeLoginCode(bad));
});
test('mistyped email domains are refused, real ones pass', () => {
  assert.throws(() => assertEmailLooksRight('rishabhtyagi162@gamil.com'));
  assert.doesNotThrow(() => assertEmailLooksRight('rishabhtyagi162@gmail.com'));
  assert.doesNotThrow(() => assertEmailLooksRight('a@company.in'));
});
