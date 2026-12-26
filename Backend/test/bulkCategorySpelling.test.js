import test from 'node:test';
import assert from 'node:assert/strict';
import { looksSame, spellingIssue } from '../src/modules/food/shared/bulkImage.js';

test('distinct category names like North Indian vs South Indian or PATTIES vs PASTRIES are not flagged', () => {
  assert.equal(looksSame('North Indian', 'South Indian'), false);
  assert.equal(looksSame('PATTIES', 'PASTRIES'), false);
  assert.equal(looksSame('CAKES', 'BAKES'), false);
  assert.equal(looksSame('ROLLS', 'BOWLS'), false);
  assert.equal(spellingIssue('North Indian', ['South Indian']), '');
  assert.equal(spellingIssue('PATTIES', ['PASTRIES']), '');
});

test('actual typos like South Indain or Chinesse are still caught', () => {
  assert.equal(looksSame('South Indain', 'South Indian'), true);
  assert.equal(looksSame('Chinesse', 'Chinese'), true);
  assert.match(spellingIssue('South Indain', ['South Indian']), /Did you mean "South Indian"/);
  assert.match(spellingIssue('Chinesse', ['Chinese']), /Did you mean "Chinese"/);
});
