import assert from 'node:assert/strict';
import { isInTimeSlot, timeSlotFromBody, slotDescription } from './timeSlot.js';

// IST helper: build a Date from IST wall-clock (UTC+5:30)
const ist = (y, m, d, h, min = 0) => new Date(Date.UTC(y, m - 1, d, h, min) - 5.5 * 3600 * 1000);
const morning = { availableFrom: '08:00', availableTo: '10:00' };

// Dec 13 2026 is a Sunday
assert.equal(isInTimeSlot(morning, ist(2026, 12, 13, 9)), true);
assert.equal(isInTimeSlot(morning, ist(2026, 12, 13, 7, 59)), false);
assert.equal(isInTimeSlot(morning, ist(2026, 12, 13, 10)), false);
assert.equal(isInTimeSlot({}, ist(2026, 12, 13, 3)), true);

// weekdays: Sunday only
const sun = { ...morning, availableDays: [0] };
assert.equal(isInTimeSlot(sun, ist(2026, 12, 13, 9)), true);
assert.equal(isInTimeSlot(sun, ist(2026, 12, 14, 9)), false);

// months: Jan-Mar only
const winter = { ...morning, availableMonths: [1, 2, 3] };
assert.equal(isInTimeSlot(winter, ist(2026, 2, 10, 9)), true);
assert.equal(isInTimeSlot(winter, ist(2026, 12, 13, 9)), false);

// days without a time window = whole day
assert.equal(isInTimeSlot({ availableDays: [1] }, ist(2026, 12, 14, 23)), true);
assert.equal(isInTimeSlot({ availableDays: [1] }, ist(2026, 12, 13, 12)), false);

// overnight window Sunday 22:00-02:00: Monday 01:00 still counts as Sunday's window
const night = { availableFrom: '22:00', availableTo: '02:00', availableDays: [0] };
assert.equal(isInTimeSlot(night, ist(2026, 12, 13, 23)), true);
assert.equal(isInTimeSlot(night, ist(2026, 12, 14, 1)), true);
assert.equal(isInTimeSlot(night, ist(2026, 12, 14, 23)), false);

// body parsing
assert.deepEqual(timeSlotFromBody({ availableDays: [1, 1, 0], availableMonths: [12] }), { availableDays: [0, 1], availableMonths: [12] });
assert.deepEqual(timeSlotFromBody({ availableDays: [0, 1, 2, 3, 4, 5, 6] }), { availableDays: [] });
assert.throws(() => timeSlotFromBody({ availableDays: [7] }));
assert.throws(() => timeSlotFromBody({ availableMonths: [0] }));
assert.deepEqual(timeSlotFromBody({}), {});
assert.match(slotDescription(sun), /8:00 AM to 10:00 AM \| Sun/);
console.log('timeSlot tests ok');
