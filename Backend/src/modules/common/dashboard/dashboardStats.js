// Dashboard numbers of one restaurant or seller. Pure, so it can be tested without a database.
// rows: { id, createdAt, status, earning, commission, customer, cash, items: [{ name, qty }] }
const IST_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const ist = (date) => new Date(new Date(date).getTime() + IST_MS);
const dayNo = (date) => Math.floor(ist(date).getTime() / DAY_MS);
const kind = (status) => (status === 'delivered' ? 'delivered' : /cancel|reject/.test(status) ? 'cancelled' : 'active');

function totals(rows) {
    const delivered = rows.filter((r) => kind(r.status) === 'delivered');
    const cancelled = rows.filter((r) => kind(r.status) === 'cancelled').length;
    const earning = money(delivered.reduce((s, r) => s + (Number(r.earning) || 0), 0));
    return {
        orders: rows.length,
        delivered: delivered.length,
        cancelled,
        active: rows.length - delivered.length - cancelled,
        earning,
        commission: money(delivered.reduce((s, r) => s + (Number(r.commission) || 0), 0)),
        averageEarning: delivered.length ? money(earning / delivered.length) : 0,
    };
}

export function buildDashboardStats(rows, now = new Date()) {
    const today = dayNo(now);
    const age = (r) => today - dayNo(r.createdAt);
    const within = (from, to) => rows.filter((r) => age(r) >= from && age(r) <= to);
    const month = within(0, 29);

    const series = Array.from({ length: 14 }, (_, i) => {
        const back = 13 - i;
        const t = totals(within(back, back));
        const date = new Date((today - back) * DAY_MS);
        return {
            label: date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
            orders: t.orders,
            earning: t.earning,
        };
    });

    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0 }));
    month.forEach((r) => { hours[ist(r.createdAt).getUTCHours()].orders += 1; });

    const items = new Map();
    month.filter((r) => kind(r.status) === 'delivered').forEach((r) => (r.items || []).forEach((it) => {
        const name = it.name || 'Item';
        items.set(name, (items.get(name) || 0) + (Number(it.qty) || 1));
    }));

    const perCustomer = new Map();
    month.forEach((r) => {
        if (r.customer) perCustomer.set(r.customer, (perCustomer.get(r.customer) || 0) + 1);
    });

    return {
        today: totals(within(0, 0)),
        yesterday: totals(within(1, 1)),
        week: totals(within(0, 6)),
        previousWeek: totals(within(7, 13)),
        month: totals(month),
        allTime: totals(rows),
        series,
        hours,
        topItems: [...items.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, qty]) => ({ name, qty })),
        customers: { total: perCustomer.size, repeat: [...perCustomer.values()].filter((n) => n > 1).length },
        payments: {
            cash: month.filter((r) => r.cash).length,
            online: month.filter((r) => !r.cash).length,
        },
        recent: [...rows]
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            .slice(0, 8)
            .map((r) => ({
                id: r.id,
                createdAt: r.createdAt,
                status: r.status,
                earning: kind(r.status) === 'delivered' ? money(r.earning) : null,
                items: (r.items || []).map((it) => `${it.qty || 1} × ${it.name || 'Item'}`).join(', '),
            })),
    };
}
