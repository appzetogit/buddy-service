import { test } from 'node:test';
import assert from 'node:assert';
import landing from '../src/modules/food/landing/routes/landing.routes.js';
import payments from '../src/core/payments/payment.routes.js';

const routes = (router) => router.stack.filter((l) => l.route).map((l) => ({
    path: l.route.path,
    methods: Object.keys(l.route.methods),
    handlers: l.route.stack.length,
}));

test('landing: every banner write and the admin settings read carry the admin guards', () => {
    const open = routes(landing).filter((r) =>
        (r.methods.some((m) => m !== 'get') || r.path === '/hero-banners/landing/settings') && r.handlers < 4);
    assert.deepStrictEqual(open, []);
});

test('payments: admin finance routes carry the admin guards', () => {
    const open = routes(payments).filter((r) => r.path.startsWith('/admin/') && r.handlers < 3);
    assert.deepStrictEqual(open, []);
});
