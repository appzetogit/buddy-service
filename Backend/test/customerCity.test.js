import test from 'node:test';
import assert from 'node:assert/strict';
import { customerCity } from '../src/utils/customerCity.js';

test('default address wins, then first with a city, else empty', () => {
  assert.equal(customerCity([{ city: 'Indore' }, { city: 'Bhopal', isDefault: true }]), 'Bhopal');
  assert.equal(customerCity([{ city: '' }, { city: ' Dewas ' }]), 'Dewas');
  assert.equal(customerCity([]), '');
  assert.equal(customerCity(undefined), '');
});
