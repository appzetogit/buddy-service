// node src/modules/food/orders/services/dispatchWait.test.mjs  (needs MONGO_URI of a scratch DB)
import assert from 'assert';
import mongoose from 'mongoose';
await mongoose.connect(process.env.MONGO_URI, { autoIndex: false });
const w = await import('./dispatchWait.service.js');
const { quickHuntLimitMs, quickHuntStartedAt } = await import('../../../quick-commerce/services/quickDeliverySettings.service.js');
try {
    assert.deepStrictEqual(await w.getDispatchWaitSettings(), { foodNoDriverMinutes: 8, queueEnabled: true, queueMaxMinutes: 60 });
    await assert.rejects(w.saveDispatchWaitSettings({ foodNoDriverMinutes: 0 }), (e) => e.statusCode === 400);
    await assert.rejects(w.saveDispatchWaitSettings({ queueMaxMinutes: 5 }), (e) => e.statusCode === 400);
    const s = await w.saveDispatchWaitSettings({ foodNoDriverMinutes: 15, queueMaxMinutes: 90, queueEnabled: false });
    assert.deepStrictEqual(s, { foodNoDriverMinutes: 15, queueEnabled: false, queueMaxMinutes: 90 });

    // normal order: the admin's no-driver time; queued order: the queue time
    assert.strictEqual(w.foodHuntLimitMs({}, s), 15 * 60000);
    assert.strictEqual(w.foodHuntLimitMs({ dispatch: { queuedForDriver: true } }, s), 90 * 60000);
    assert.strictEqual(await quickHuntLimitMs({ dispatch: { queuedForDriver: true } }), 90 * 60000);
    assert.strictEqual(await quickHuntLimitMs({}), 8 * 60000); // QC keeps its own noRiderCancelMinutes (default 8)

    // the attempt cap must not cancel while the order is inside its time
    const fresh = { createdAt: new Date(Date.now() - 10 * 60000), statusHistory: [] };
    assert.strictEqual(await w.stillInsideHuntWindow(fresh), true); // 10 min < 15
    assert.strictEqual(await w.stillInsideHuntWindow({ ...fresh, createdAt: new Date(Date.now() - 20 * 60000) }), false);
    // an activated scheduled order counts from the moment it went live
    const live = { createdAt: new Date(Date.now() - 5 * 3600000), statusHistory: [{ to: 'created', at: new Date() }] };
    assert.strictEqual(await w.stillInsideHuntWindow(live), true);
    assert.ok(quickHuntStartedAt({ createdAt: new Date(0), activatedAt: new Date(5000) }) === 5000);
    console.log('ALL PASSED');
} catch (err) {
    console.error(err);
    process.exitCode = 1;
} finally {
    await mongoose.connection.dropDatabase();
    process.exit(process.exitCode || 0);
}
