import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fcmRoutes from '../src/core/notifications/fcm.routes.js';
import { signSellerRegistrationToken } from '../src/core/auth/token.util.js';

test('a seller who is still registering is not told the session is dead', async (t) => {
    const server = express().use(express.json()).use(fcmRoutes).listen(0);
    t.after(() => server.close());
    for (const path of ['save', 'mobile/save']) {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${signSellerRegistrationToken('9000000000')}` },
            body: JSON.stringify({ token: 'x' }),
        });
        assert.equal(res.status, 409);
    }
});
