import test from 'node:test';
import assert from 'node:assert/strict';
import { minutesLate, rideLateInfo, LATE_LIMITS } from '../src/core/lateOrderAlerts.service.js';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const ago = (m) => new Date(NOW - m * 60000);

test('order is late only after promised time + grace', () => {
  assert.ok(minutesLate({ createdAt: ago(40), estimatedTime: 30 }, NOW, 15) <= 0);
  assert.equal(minutesLate({ createdAt: ago(60), estimatedTime: 30 }, NOW, 15), 15);
});
test('scheduled order counts from its scheduled time, not creation', () => {
  assert.ok(minutesLate({ createdAt: ago(600), scheduledAt: ago(10), estimatedTime: 30 }, NOW, 15) <= 0);
});
test('missing estimate falls back to 30 min', () => {
  assert.equal(minutesLate({ createdAt: ago(50) }, NOW, 15), 5);
});
test('ride stages use their own limits', () => {
  assert.equal(rideLateInfo({ status: 'searching', createdAt: ago(5) }, NOW), null);
  assert.ok(rideLateInfo({ status: 'searching', createdAt: ago(LATE_LIMITS.taxiSearchingMin + 1) }, NOW));
  assert.ok(rideLateInfo({ status: 'accepted', acceptedAt: ago(LATE_LIMITS.taxiAcceptedMin + 1) }, NOW));
  assert.equal(rideLateInfo({ status: 'completed', createdAt: ago(999) }, NOW), null);
});
