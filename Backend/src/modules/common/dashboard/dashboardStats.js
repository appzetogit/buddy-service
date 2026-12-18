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

const dayOf = (text) => (/^\d{4}-\d{2}-\d{2}$/.test(text || '') ? Math.floor(Date.parse(`${text}T00:00:00Z`) / DAY_MS) : NaN);
const label = (day, options) => new Date(day * DAY_MS).toLocaleDateString('en-IN', { timeZone: 'UTC', ...options });
const full = { day: 'numeric', month: 'short', year: 'numeric' };

/** First and last IST day of the chosen filter; anything unreadable falls back to the last 30 days. */
function chosenDays({ period, from, to } = {}, today) {
    if (period === 'today') return [today, today];
    if (period === 'week') return [today - 6, today];
    if (period === 'year') {
        const now = new Date(today * DAY_MS);
        return [Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1) / DAY_MS, today];
    }
    const a = dayOf(from);
    const b = dayOf(to);
    if (period === 'custom' && !Number.isNaN(a) && !Number.isNaN(b)) return a <= b ? [a, b] : [b, a];
    return [today - 29, today];
}

// one point per day; long ranges get one point per month
function seriesOf(rows, first, last) {
    const monthly = last - first > 62;
    const keyOf = (day) => (monthly ? label(day, { month: 'short', year: '2-digit' }) : label(day, { day: 'numeric', month: 'short' }));
    const points = new Map();
    for (let day = first; day <= last; day += 1) {
        if (!points.has(keyOf(day))) points.set(keyOf(day), { label: keyOf(day), orders: 0, earning: 0 });
    }
    rows.forEach((r) => {
        const point = points.get(keyOf(dayNo(r.createdAt)));
        point.orders += 1;
        if (kind(r.status) === 'delivered') point.earning = money(point.earning + (Number(r.earning) || 0));
    });
    return [...points.values()];
}

export function buildDashboardStats(rows, now = new Date(), query = {}) {
    const today = dayNo(now);
    const [first, last] = chosenDays(query, today);
    const between = (a, b) => rows.filter((r) => { const day = dayNo(r.createdAt); return day >= a && day <= b; });
    const inRange = between(first, last);

    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0 }));
    inRange.forEach((r) => { hours[ist(r.createdAt).getUTCHours()].orders += 1; });

    const items = new Map();
    inRange.filter((r) => kind(r.status) === 'delivered').forEach((r) => (r.items || []).forEach((it) => {
        const name = it.name || 'Item';
        items.set(name, (items.get(name) || 0) + (Number(it.qty) || 1));
    }));

    const perCustomer = new Map();
    inRange.forEach((r) => {
        if (r.customer) perCustomer.set(r.customer, (perCustomer.get(r.customer) || 0) + 1);
    });

    return {
        range: { label: first === last ? label(first, full) : `${label(first, full)} – ${label(last, full)}` },
        today: totals(between(today, today)),
        yesterday: totals(between(today - 1, today - 1)),
        period: totals(inRange),
        previous: totals(between(first - (last - first + 1), first - 1)),
        allTime: totals(rows),
        series: seriesOf(inRange, first, last),
        hours,
        topItems: [...items.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, qty]) => ({ name, qty })),
        customers: { total: perCustomer.size, repeat: [...perCustomer.values()].filter((n) => n > 1).length },
        payments: {
            cash: inRange.filter((r) => r.cash).length,
            online: inRange.filter((r) => !r.cash).length,
        },
        recent: [...inRange]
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
