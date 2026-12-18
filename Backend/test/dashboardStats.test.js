import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardStats } from '../src/modules/common/dashboard/dashboardStats.js';

test('dashboard stats: IST days, earning only from delivered, top items', () => {
    const now = new Date('2026-12-18T10:00:00+05:30');
    const row = (id, createdAt, status, earning, extra = {}) => ({ id, createdAt, status, earning, commission: 10, items: [{ name: 'Dosa', qty: 2 }], customer: 'a', ...extra });
    const rows = [
        row('1', '2026-12-18T00:30:00+05:30', 'delivered', 100),
        row('2', '2026-12-18T09:00:00+05:30', 'cancelled_by_user', 500),
        row('3', '2026-12-17T23:30:00+05:30', 'preparing', 500, { cash: true }),
        row('4', '2026-12-10T12:00:00+05:30', 'delivered', 50),
        row('5', '2026-10-01T12:00:00+05:30', 'delivered', 70),
    ];
    const d = buildDashboardStats(rows, now, { period: 'week' });
    assert.deepEqual([d.today.orders, d.today.earning, d.today.cancelled], [2, 100, 1]);
    assert.deepEqual([d.yesterday.orders, d.yesterday.active], [1, 1]);
    assert.deepEqual([d.period.earning, d.previous.earning, d.allTime.earning], [100, 50, 220]);
    assert.equal(d.series.length, 7);
    assert.equal(d.series[6].earning, 100);
    assert.equal(buildDashboardStats(rows, now).period.earning, 150);
    const year = buildDashboardStats(rows, now, { period: 'year' });
    assert.deepEqual([year.series.length, year.period.earning], [12, 220]);
    const custom = buildDashboardStats(rows, now, { period: 'custom', from: '2026-10-02', to: '2026-10-01' });
    assert.deepEqual([custom.period.earning, custom.series.length, custom.recent.length], [70, 2, 1]);
    assert.equal(buildDashboardStats(rows, now, { period: 'custom', from: 'x' }).period.earning, 150);
    assert.equal(d.hours[0].orders, 1);
    assert.deepEqual(d.topItems, [{ name: 'Dosa', qty: 2 }]);
    assert.deepEqual(d.customers, { total: 1, repeat: 1 });
    assert.deepEqual(d.payments, { cash: 1, online: 2 });
    assert.equal(d.recent[0].id, '2');
    assert.equal(d.recent[0].earning, null);
});
