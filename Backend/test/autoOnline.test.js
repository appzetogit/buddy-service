import test from 'node:test';
import assert from 'node:assert/strict';
import { hoursState } from '../src/modules/food/restaurant/services/autoOnline.service.js';

// 10:00-12:00 every day; the instants are UTC, the hours India time (UTC+5:30).
const week = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    .map((day) => ({ day, isOpen: true, openingTime: '10:00', closingTime: '12:00' }));
const ist = (hhmm) => new Date(`2027-01-04T${hhmm}:00+05:30`); // a Monday

test('auto online: open between opening and closing time (India time)', () => {
    assert.equal(hoursState(week, ist('09:59')), 'closed');
    assert.equal(hoursState(week, ist('10:00')), 'open');
    assert.equal(hoursState(week, ist('11:30')), 'open');
    assert.equal(hoursState(week, ist('12:01')), 'closed');
    assert.equal(hoursState([], ist('11:00')), null);
    const mondayOff = week.map((d) => (d.day === 'Monday' ? { ...d, isOpen: false } : d));
    assert.equal(hoursState(mondayOff, ist('11:00')), 'closed');
});
