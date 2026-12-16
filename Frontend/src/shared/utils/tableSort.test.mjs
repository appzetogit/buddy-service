import test from 'node:test';
import assert from 'node:assert/strict';
import { sortValue, compareCells } from './tableSort.js';

const sorted = (list, dir = 1) => [...list].sort((a, b) => compareCells(a, b, dir));

test('money and counts sort as numbers', () => {
    assert.deepEqual(sorted(['₹397.00', '₹88.00', '₹1,200.00', '₹105.00 COD']), ['₹88.00', '₹105.00 COD', '₹397.00', '₹1,200.00']);
    assert.equal(sortValue('12%'), 12);
});

test('dates sort by time, day-first for slashes', () => {
    assert.deepEqual(sorted(['16 Dec 2026, 2:30 PM', '2 Jan 2026, 9:00 AM']), ['2 Jan 2026, 9:00 AM', '16 Dec 2026, 2:30 PM']);
    assert.deepEqual(sorted(['02/03/2026', '10/01/2026']), ['10/01/2026', '02/03/2026']);
});

test('text and ids sort naturally, empty cells stay last both ways', () => {
    assert.deepEqual(sorted(['FOD-10', '-', 'FOD-9']), ['FOD-9', 'FOD-10', '-']);
    assert.deepEqual(sorted(['FOD-10', '-', 'FOD-9'], -1), ['FOD-10', 'FOD-9', '-']);
});
