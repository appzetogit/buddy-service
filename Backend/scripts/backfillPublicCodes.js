// One-off: give every restaurant (REST######) and seller (SELL######) that has no public code one.
// Restaurants keep the number the admin list already showed for them (last 6 digits of their database id)
// when it is still free, so ids people have already copied stay valid. Only `publicCode` is written.
// Safe to re-run: documents that already have a code are skipped.
// Usage: node scripts/backfillPublicCodes.js [--dry]
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { FoodRestaurant } from '../src/modules/food/restaurant/models/restaurant.model.js';
import { Seller } from '../src/modules/quick-commerce/seller/models/seller.model.js';
import { uniquePublicCode } from '../src/utils/publicCode.js';

dotenv.config();
const dry = process.argv.includes('--dry');

// Same number the admin restaurant list derived from the database id.
const shownNumber = (id) => {
    const digits = String(id).match(/\d+/g)?.join('');
    return digits ? digits.slice(-6).padStart(6, '0') : '';
};

async function fill(Model, prefix, preferred) {
    const missing = await Model.collection.find({ publicCode: { $exists: false } }, { projection: { _id: 1 } }).toArray();
    const taken = new Set((await Model.collection.find({ publicCode: { $exists: true } }, { projection: { publicCode: 1 } }).toArray()).map((d) => d.publicCode));
    let kept = 0;
    for (const { _id } of missing) {
        let code = preferred ? `${prefix}${preferred(_id)}` : '';
        if (!/^[A-Z]+\d{6}$/.test(code) || taken.has(code)) code = await uniquePublicCode(Model, prefix);
        else kept += 1;
        taken.add(code);
        if (!dry) await Model.collection.updateOne({ _id, publicCode: { $exists: false } }, { $set: { publicCode: code } });
    }
    console.log(`${prefix}: ${missing.length} without a code${dry ? ' (dry run)' : ' now have one'}, ${kept} kept the number already shown`);
}

async function run() {
    const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;
    if (!mongoUri) throw new Error('MONGO_URI or MONGODB_URI is required in Backend/.env');
    await mongoose.connect(mongoUri);
    await fill(FoodRestaurant, 'REST', shownNumber);
    await fill(Seller, 'SELL');
    // Only this one index (Model.createIndexes would also retry other, older indexes of the schema).
    if (!dry) for (const Model of [FoodRestaurant, Seller]) await Model.collection.createIndex({ publicCode: 1 }, { unique: true, sparse: true, name: 'publicCode_1' });
    await mongoose.disconnect();
}

run().catch((err) => { console.error(err); process.exit(1); });
