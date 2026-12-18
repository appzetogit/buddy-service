import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardStats } from '../src/modules/common/dashboard/dashboardStats.js';

test('dashboard stats: IST days, earning only from delivered, top items', () => {
    const now = new Date('2026-12-18T10:00:00+05:30');
    const row = (id, createdAt, status, earning, extra = {}) => ({ id, createdAt, status, earning, commission: 10, items: [{ name: 'Dosa', qty: 2 }], customer: 'a', ...extra });
    const d = buildDashboardStats([
        row('1', '2026-12-18T00:30:00+05:30', 'delivered', 100),
        row('2', '2026-12-18T09:00:00+05:30', 'cancelled_by_user', 500),
        row('3', '2026-12-17T23:30:00+05:30', 'preparing', 500, { cash: true }),
        row('4', '2026-12-10T12:00:00+05:30', 'delivered', 50),
        row('5', '2026-10-01T12:00:00+05:30', 'delivered', 70),
    ], now);
    assert.deepEqual([d.today.orders, d.today.earning, d.today.cancelled], [2, 100, 1]);
    assert.deepEqual([d.yesterday.orders, d.yesterday.active], [1, 1]);
    assert.deepEqual([d.week.earning, d.previousWeek.earning, d.month.earning, d.allTime.earning], [100, 50, 150, 220]);
    assert.equal(d.series.length, 14);
    assert.equal(d.series[13].earning, 100);
    assert.equal(d.hours[0].orders, 1);
    assert.deepEqual(d.topItems, [{ name: 'Dosa', qty: 4 }]);
    assert.deepEqual(d.customers, { total: 1, repeat: 1 });
    assert.deepEqual(d.payments, { cash: 1, online: 3 });
    assert.equal(d.recent[0].id, '2');
    assert.equal(d.recent[0].earning, null);
});
