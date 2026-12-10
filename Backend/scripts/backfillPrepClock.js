// One-off: give the prep clock to food orders that were accepted before it existed, so they can show a
// countdown / "late" flag too. Start = when the order moved to confirmed/preparing, minutes = the
// pickup's prepMinutes (else 15). Safe to re-run: only orders without a prepDueAt are touched.
// Usage: node scripts/backfillPrepClock.js [--dry]
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { FoodOrder } from '../src/modules/food/orders/models/order.model.js';
import { DEFAULT_PREP_MINUTES } from '../src/modules/food/orders/services/order-lifecycle.policy.js';

dotenv.config();
const dry = process.argv.includes('--dry');

async function run() {
    const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;
    if (!mongoUri) throw new Error('MONGO_URI or MONGODB_URI is required in Backend/.env');
    await mongoose.connect(mongoUri);
    const orders = await FoodOrder.find({ orderStatus: { $in: ['confirmed', 'preparing'] }, prepDueAt: null }).lean();
    console.log(`${orders.length} accepted orders without a prep clock${dry ? ' (dry run)' : ''}`);
    for (const o of orders) {
        const accepted = (o.statusHistory || []).find((h) => ['confirmed', 'preparing'].includes(String(h?.to || '')));
        const start = new Date(accepted?.at || o.updatedAt || o.createdAt);
        const pickups = (o.pickups || []).map((p) => {
            const minutes = Number(p.prepMinutes) > 0 ? Number(p.prepMinutes) : DEFAULT_PREP_MINUTES;
            return { ...p, prepStartedAt: p.prepStartedAt || start, prepDueAt: p.prepDueAt || new Date(start.getTime() + minutes * 60000) };
        });
        const minutes = Number(o.prepMinutes) > 0 ? Number(o.prepMinutes) : DEFAULT_PREP_MINUTES;
        const due = pickups.length ? new Date(Math.max(...pickups.map((p) => p.prepDueAt.getTime()))) : new Date(start.getTime() + minutes * 60000);
        if (!dry) {
            await FoodOrder.updateOne(
                { _id: o._id, prepDueAt: null },
                { $set: { prepMinutes: minutes, prepStartedAt: start, prepDueAt: due, ...(pickups.length ? { pickups } : {}) } },
            );
        }
        console.log(`${o.order_id || o._id}: start ${start.toISOString()} due ${due.toISOString()}`);
    }
    await mongoose.disconnect();
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
